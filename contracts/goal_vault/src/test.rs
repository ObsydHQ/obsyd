//! GoalVault unit tests.
//!
//! The safety story is the product, so the tests that matter fail closed:
//! early withdraw is refused, a stranger cannot open somebody else's box,
//! an emergency request does not move money until the wait is over, and a
//! cancelled request locks the box again. Support deposits (anybody can add)
//! and the happy-path unlock + certificate are covered alongside.
//!
//! Error assertions go through the generated `try_f(..)` twins, per the
//! workspace convention in contracts/README.md. Authorization failures
//! (`require_auth` of the wrong address) fail at the host, so those assert
//! `Err(Err(_))`, not a `GoalVaultError` variant.

extern crate alloc;

use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token, Address, Env, IntoVal, String,
};

use crate::{GoalVault, GoalVaultClient, GoalVaultError, DEFAULT_EMERGENCY_WAIT_SECS};

const DAY: u64 = 24 * 60 * 60;
const NOW: u64 = 1_800_000_000;

struct Setup<'a> {
    env: Env,
    client: GoalVaultClient<'a>,
    token: token::StellarAssetClient<'a>,
    token_id: Address,
    owner: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token_id = sac.address();
    let vault = env.register(GoalVault, (token_id.clone(),));
    let client = GoalVaultClient::new(&env, &vault);
    let owner = Address::generate(&env);
    Setup {
        token: token::StellarAssetClient::new(&env, &token_id),
        env,
        client,
        token_id,
        owner,
    }
}

fn error_of<T>(got: Result<T, Result<GoalVaultError, soroban_sdk::InvokeError>>) -> GoalVaultError {
    got.err().expect("expected the call to fail").unwrap()
}

impl Setup<'_> {
    fn fund(&self, who: &Address, amount: i128) {
        self.token.mint(who, &amount);
    }
    fn balance(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.token_id).balance(who)
    }
    fn create_goal(&self, unlock_at: u64, wait: u64) -> u64 {
        self.client.create_goal(
            &self.owner,
            &String::from_str(&self.env, "Rent"),
            &1_000,
            &unlock_at,
            &wait,
        )
    }
    fn set_time(&self, ts: u64) {
        self.env.ledger().set_timestamp(ts);
    }
}

#[test]
fn create_goal_records_the_box_and_lists_it_for_the_owner() {
    let s = setup();
    let id = s.create_goal(NOW + 30 * DAY, DEFAULT_EMERGENCY_WAIT_SECS);
    assert_eq!(id, 1);
    let goal = s.client.get_goal(&id);
    assert_eq!(goal.owner, s.owner);
    assert_eq!(goal.target, 1_000);
    assert_eq!(goal.balance, 0);
    assert_eq!(goal.unlock_at, NOW + 30 * DAY);
    assert!(!goal.withdrawn);
    assert_eq!(s.client.goals_of(&s.owner).len(), 1);
    assert_eq!(s.client.get_certificate(&id), None);

    // A second goal is a separate box with its own id.
    let id2 = s.create_goal(NOW + 60 * DAY, DEFAULT_EMERGENCY_WAIT_SECS);
    assert_eq!(id2, 2);
    assert_eq!(s.client.goals_of(&s.owner).len(), 2);
}

#[test]
fn create_goal_rejects_bad_inputs() {
    let s = setup();
    let name = String::from_str(&s.env, "Rent");
    assert_eq!(
        error_of(
            s.client
                .try_create_goal(&s.owner, &name, &0, &(NOW + DAY), &DAY)
        ),
        GoalVaultError::BadTarget
    );
    assert_eq!(
        error_of(s.client.try_create_goal(&s.owner, &name, &100, &NOW, &DAY)),
        GoalVaultError::BadUnlockDate,
        "a lock date in the past is not a lock"
    );
    assert_eq!(
        error_of(
            s.client
                .try_create_goal(&s.owner, &name, &100, &(NOW + DAY), &0)
        ),
        GoalVaultError::BadEmergencyWait,
        "a zero emergency wait would defeat the lock"
    );
}

#[test]
fn anybody_can_add_support_but_that_gives_no_right_to_remove() {
    let s = setup();
    let id = s.create_goal(NOW + 30 * DAY, DEFAULT_EMERGENCY_WAIT_SECS);
    let family = Address::generate(&s.env);
    s.fund(&family, 500);
    s.fund(&s.owner, 500);

    // Family support: add-only deposit from a different address.
    assert_eq!(s.client.deposit(&family, &id, &300), 300);
    assert_eq!(s.client.deposit(&s.owner, &id, &200), 500);
    assert_eq!(s.balance(&family), 200);
    assert_eq!(s.client.get_goal(&id).balance, 500);

    assert_eq!(
        error_of(s.client.try_deposit(&family, &id, &0)),
        GoalVaultError::BadAmount
    );
    assert_eq!(
        error_of(s.client.try_deposit(&family, &99, &10)),
        GoalVaultError::GoalNotFound
    );
}

#[test]
fn early_withdraw_is_refused_even_for_the_owner() {
    let s = setup();
    let id = s.create_goal(NOW + 30 * DAY, DEFAULT_EMERGENCY_WAIT_SECS);
    s.fund(&s.owner, 1_000);
    s.client.deposit(&s.owner, &id, &1_000);

    assert_eq!(
        error_of(s.client.try_withdraw(&id)),
        GoalVaultError::StillLocked
    );
    // Nothing moved.
    assert_eq!(s.client.get_goal(&id).balance, 1_000);
    assert_eq!(s.balance(&s.owner), 0);
}

#[test]
fn a_stranger_cannot_open_somebody_elses_box() {
    let s = setup();
    let id = s.create_goal(NOW + DAY, DEFAULT_EMERGENCY_WAIT_SECS);
    s.fund(&s.owner, 1_000);
    s.client.deposit(&s.owner, &id, &1_000);
    s.set_time(NOW + DAY); // date reached: only auth stands in the way now

    // Authorise as a stranger only. The contract asks for the *owner's*
    // auth (for an Obsyd wallet: the owner's fingerprint), so the host
    // refuses before any money moves.
    let stranger = Address::generate(&s.env);
    s.env.mock_auths(&[MockAuth {
        address: &stranger,
        invoke: &MockAuthInvoke {
            contract: &s.client.address,
            fn_name: "withdraw",
            args: (id,).into_val(&s.env),
            sub_invokes: &[],
        },
    }]);
    let got = s.client.try_withdraw(&id);
    assert!(matches!(got, Err(Err(_))), "host must refuse: {got:?}");

    s.env.mock_all_auths();
    assert_eq!(s.client.get_goal(&id).balance, 1_000);
    assert_eq!(s.balance(&stranger), 0);
}

#[test]
fn withdraw_after_the_lock_date_pays_the_owner_and_writes_a_certificate() {
    let s = setup();
    let id = s.create_goal(NOW + 30 * DAY, DEFAULT_EMERGENCY_WAIT_SECS);
    let family = Address::generate(&s.env);
    s.fund(&s.owner, 700);
    s.fund(&family, 300);
    s.client.deposit(&s.owner, &id, &700);
    s.client.deposit(&family, &id, &300);

    s.set_time(NOW + 30 * DAY);
    assert_eq!(s.client.withdraw(&id), 1_000);
    assert_eq!(s.balance(&s.owner), 1_000);
    let goal = s.client.get_goal(&id);
    assert!(goal.withdrawn);
    assert_eq!(goal.balance, 0);

    let cert = s.client.get_certificate(&id).expect("certificate written");
    assert_eq!(cert.amount, 1_000);
    assert_eq!(cert.target, 1_000);
    assert!(cert.target_met);
    assert!(!cert.was_emergency);
    assert_eq!(cert.completed_at, NOW + 30 * DAY);

    // The box is closed for good.
    assert_eq!(
        error_of(s.client.try_withdraw(&id)),
        GoalVaultError::GoalWithdrawn
    );
    assert_eq!(
        error_of(s.client.try_deposit(&s.owner, &id, &10)),
        GoalVaultError::GoalWithdrawn
    );
}

#[test]
fn emergency_unlock_waits_then_allows() {
    let s = setup();
    // Demo-length wait (60s) — the app labels this; real goals use 24h.
    let id = s.create_goal(NOW + 30 * DAY, 60);
    s.fund(&s.owner, 400);
    s.client.deposit(&s.owner, &id, &400);

    let ready_at = s.client.request_emergency(&id);
    assert_eq!(ready_at, NOW + 60);

    // Asking does not open the box.
    assert_eq!(
        error_of(s.client.try_withdraw(&id)),
        GoalVaultError::StillLocked
    );
    s.set_time(NOW + 59);
    assert_eq!(
        error_of(s.client.try_withdraw(&id)),
        GoalVaultError::StillLocked,
        "one second early is still locked"
    );
    assert_eq!(
        error_of(s.client.try_request_emergency(&id)),
        GoalVaultError::EmergencyAlreadyRequested
    );

    s.set_time(NOW + 60);
    assert_eq!(s.client.withdraw(&id), 400);
    assert_eq!(s.balance(&s.owner), 400);
    let cert = s.client.get_certificate(&id).unwrap();
    assert!(cert.was_emergency);
    assert!(!cert.target_met, "400 of a 1000 target, stated honestly");
}

#[test]
fn cancelling_an_emergency_request_locks_the_box_again() {
    let s = setup();
    let id = s.create_goal(NOW + 30 * DAY, 60);
    s.fund(&s.owner, 400);
    s.client.deposit(&s.owner, &id, &400);

    assert_eq!(
        error_of(s.client.try_cancel_emergency(&id)),
        GoalVaultError::NoEmergencyRequested
    );

    s.client.request_emergency(&id);
    s.client.cancel_emergency(&id);
    assert_eq!(s.client.get_goal(&id).emergency_requested_at, 0);

    // Even after the would-be wait, a cancelled request opens nothing.
    s.set_time(NOW + DAY);
    assert_eq!(
        error_of(s.client.try_withdraw(&id)),
        GoalVaultError::StillLocked
    );

    // A fresh request still works after a cancel.
    s.client.request_emergency(&id);
    s.set_time(NOW + DAY + 60);
    assert_eq!(s.client.withdraw(&id), 400);
}

#[test]
fn emergency_is_not_needed_once_the_date_has_passed() {
    let s = setup();
    let id = s.create_goal(NOW + DAY, DEFAULT_EMERGENCY_WAIT_SECS);
    s.set_time(NOW + DAY);
    assert_eq!(
        error_of(s.client.try_request_emergency(&id)),
        GoalVaultError::EmergencyNotNeeded
    );
    // And an empty box cannot be "opened" into a fake certificate.
    assert_eq!(
        error_of(s.client.try_withdraw(&id)),
        GoalVaultError::EmptyGoal
    );
    assert_eq!(s.client.get_certificate(&id), None);
}
