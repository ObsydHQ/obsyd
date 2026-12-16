//! GoalVault — personal goal savings, built on Obsyd.
//!
//! Simple idea: your own money, in your own locked box. Only you can open it.
//!
//! * A goal belongs to one owner address — in the app that is the owner's
//!   Obsyd passkey wallet, so `owner.require_auth()` is answered by
//!   `obsyd_account.__check_auth` verifying a fingerprint assertion. This
//!   contract needs no key system of its own.
//! * Anybody can deposit into a goal (the family support link). Putting money
//!   in needs only the payer's auth. Taking money out always needs the
//!   owner's auth, and only after the lock date — or after an emergency
//!   request has waited out its waiting period (24 hours in real use; the
//!   wait is a per-goal parameter so a demo can show a short, labelled wait).
//! * There is no group, no rotation, and no other person who can move the
//!   money. A supporter cannot remove what they added, and the owner cannot
//!   open the box early by accident or under pressure without the wait.
//! * Withdrawing writes a certificate record (goal, amount, date, whether it
//!   was an emergency open, whether the target was met) and emits a
//!   `goal/finished` event. It is a proof record from the chain, not a legal
//!   document.
//!
//! Honest limit: balances here are public, like all Stellar balances. A
//! "private goal" in the app hides the name and balance in the app and on the
//! support link; it cannot hide them on-chain.
//!
//! GoalVault is new work for Stellar Hacks: Full Orbit (Dec 2026), built
//! inside the Obsyd repo. Obsyd's passkey account and factory are the
//! pre-existing foundation; this contract is the new part.

#![no_std]

#[cfg(test)]
extern crate alloc;

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, String,
    Vec,
};

/// Ledger count to extend storage to on write — the same window the account
/// and factory contracts use.
const EXTEND_TO: u32 = 40_000;
/// Below this remaining lifetime an entry is due for extension.
const EXTEND_MIN: u32 = 20_000;

/// The real emergency wait the app uses: 24 hours. The contract takes the
/// wait per goal so a demo goal can use a short, clearly labelled wait.
pub const DEFAULT_EMERGENCY_WAIT_SECS: u64 = 24 * 60 * 60;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum GoalVaultError {
    GoalNotFound = 1,
    BadTarget = 2,
    BadUnlockDate = 3,
    BadEmergencyWait = 4,
    BadAmount = 5,
    GoalWithdrawn = 6,
    StillLocked = 7,
    EmergencyAlreadyRequested = 8,
    NoEmergencyRequested = 9,
    EmergencyNotNeeded = 10,
    EmptyGoal = 11,
    NameTooLong = 12,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Token,
    NextId,
    Goal(u64),
    Certificate(u64),
    GoalsOf(Address),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Goal {
    pub id: u64,
    pub owner: Address,
    pub name: String,
    pub target: i128,
    pub balance: i128,
    pub unlock_at: u64,
    pub emergency_wait_secs: u64,
    /// 0 = no emergency request pending.
    pub emergency_requested_at: u64,
    pub withdrawn: bool,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Certificate {
    pub goal_id: u64,
    pub owner: Address,
    pub name: String,
    pub target: i128,
    pub amount: i128,
    pub completed_at: u64,
    pub was_emergency: bool,
    pub target_met: bool,
}

fn write_persistent<V>(env: &Env, key: &DataKey, value: &V)
where
    V: soroban_sdk::IntoVal<Env, soroban_sdk::Val> + soroban_sdk::TryFromVal<Env, soroban_sdk::Val>,
{
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, EXTEND_MIN, EXTEND_TO);
}

fn read_goal(env: &Env, goal_id: u64) -> Result<Goal, GoalVaultError> {
    let key = DataKey::Goal(goal_id);
    let goal: Goal = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(GoalVaultError::GoalNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, EXTEND_MIN, EXTEND_TO);
    Ok(goal)
}

fn token_client(env: &Env) -> token::Client<'_> {
    let token: Address = env
        .storage()
        .instance()
        .get(&DataKey::Token)
        .expect("token is set by the constructor");
    token::Client::new(env, &token)
}

#[contract]
pub struct GoalVault;

#[contractimpl]
impl GoalVault {
    /// The savings token is bound at deploy time (the native XLM SAC on
    /// testnet), so there is no `initialize` call for someone else to win.
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::NextId, &1u64);
        env.storage().instance().extend_ttl(EXTEND_MIN, EXTEND_TO);
    }

    pub fn token(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::Token)
            .expect("token is set by the constructor")
    }

    /// Create a locked goal box for `owner`. The owner must authorise, so a
    /// goal is always created by its owner — for an Obsyd wallet that means
    /// a fingerprint assertion answered by `obsyd_account.__check_auth`.
    pub fn create_goal(
        env: Env,
        owner: Address,
        name: String,
        target: i128,
        unlock_at: u64,
        emergency_wait_secs: u64,
    ) -> Result<u64, GoalVaultError> {
        owner.require_auth();
        if target <= 0 {
            return Err(GoalVaultError::BadTarget);
        }
        let now = env.ledger().timestamp();
        if unlock_at <= now {
            return Err(GoalVaultError::BadUnlockDate);
        }
        if emergency_wait_secs == 0 {
            return Err(GoalVaultError::BadEmergencyWait);
        }
        if name.len() > 64 {
            return Err(GoalVaultError::NameTooLong);
        }

        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(1);
        env.storage().instance().set(&DataKey::NextId, &(id + 1));
        env.storage().instance().extend_ttl(EXTEND_MIN, EXTEND_TO);

        let goal = Goal {
            id,
            owner: owner.clone(),
            name,
            target,
            balance: 0,
            unlock_at,
            emergency_wait_secs,
            emergency_requested_at: 0,
            withdrawn: false,
            created_at: now,
        };
        write_persistent(&env, &DataKey::Goal(id), &goal);

        let key = DataKey::GoalsOf(owner);
        let mut ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or(Vec::new(&env));
        ids.push_back(id);
        write_persistent(&env, &key, &ids);

        env.events().publish(
            (symbol_short!("goal"), symbol_short!("created")),
            (id, goal.owner.clone(), goal.target, goal.unlock_at),
        );
        Ok(id)
    }

    /// Put money into a goal. Anybody can do this — that is the family
    /// support link. Only the payer authorises; a supporter gains no right
    /// to take money back out. Returns the goal's new balance.
    pub fn deposit(
        env: Env,
        from: Address,
        goal_id: u64,
        amount: i128,
    ) -> Result<i128, GoalVaultError> {
        from.require_auth();
        if amount <= 0 {
            return Err(GoalVaultError::BadAmount);
        }
        let mut goal = read_goal(&env, goal_id)?;
        if goal.withdrawn {
            return Err(GoalVaultError::GoalWithdrawn);
        }
        token_client(&env).transfer(&from, &env.current_contract_address(), &amount);
        goal.balance += amount;
        write_persistent(&env, &DataKey::Goal(goal_id), &goal);
        env.events().publish(
            (symbol_short!("goal"), symbol_short!("deposit")),
            (goal_id, from, amount, goal.balance),
        );
        Ok(goal.balance)
    }

    /// Open the box: the full balance goes to the owner. Only the owner can
    /// authorise this — for an Obsyd wallet, only their fingerprint — and
    /// only once the lock date has passed or an emergency request has waited
    /// out its waiting period. Writes the certificate record.
    pub fn withdraw(env: Env, goal_id: u64) -> Result<i128, GoalVaultError> {
        let mut goal = read_goal(&env, goal_id)?;
        goal.owner.require_auth();
        if goal.withdrawn {
            return Err(GoalVaultError::GoalWithdrawn);
        }
        if goal.balance <= 0 {
            return Err(GoalVaultError::EmptyGoal);
        }
        let now = env.ledger().timestamp();
        let date_reached = now >= goal.unlock_at;
        let emergency_ready = goal.emergency_requested_at != 0
            && now >= goal.emergency_requested_at + goal.emergency_wait_secs;
        if !date_reached && !emergency_ready {
            return Err(GoalVaultError::StillLocked);
        }

        let amount = goal.balance;
        let was_emergency = !date_reached && emergency_ready;
        goal.balance = 0;
        goal.withdrawn = true;
        goal.emergency_requested_at = 0;
        write_persistent(&env, &DataKey::Goal(goal_id), &goal);

        let certificate = Certificate {
            goal_id,
            owner: goal.owner.clone(),
            name: goal.name.clone(),
            target: goal.target,
            amount,
            completed_at: now,
            was_emergency,
            target_met: amount >= goal.target,
        };
        write_persistent(&env, &DataKey::Certificate(goal_id), &certificate);

        token_client(&env).transfer(&env.current_contract_address(), &goal.owner, &amount);
        env.events().publish(
            (symbol_short!("goal"), symbol_short!("finished")),
            (goal_id, goal.owner.clone(), amount, was_emergency),
        );
        Ok(amount)
    }

    /// Ask to open early. This does not move money: it starts the wait
    /// (24 hours in real use). The owner can cancel any time during the
    /// wait. Returns the timestamp when the box may be opened.
    pub fn request_emergency(env: Env, goal_id: u64) -> Result<u64, GoalVaultError> {
        let mut goal = read_goal(&env, goal_id)?;
        goal.owner.require_auth();
        if goal.withdrawn {
            return Err(GoalVaultError::GoalWithdrawn);
        }
        let now = env.ledger().timestamp();
        if now >= goal.unlock_at {
            return Err(GoalVaultError::EmergencyNotNeeded);
        }
        if goal.emergency_requested_at != 0 {
            return Err(GoalVaultError::EmergencyAlreadyRequested);
        }
        goal.emergency_requested_at = now;
        write_persistent(&env, &DataKey::Goal(goal_id), &goal);
        let ready_at = now + goal.emergency_wait_secs;
        env.events().publish(
            (symbol_short!("goal"), symbol_short!("emerg_req")),
            (goal_id, goal.owner.clone(), ready_at),
        );
        Ok(ready_at)
    }

    /// Cancel a pending emergency request during the wait. The box goes
    /// back to being simply locked until its date.
    pub fn cancel_emergency(env: Env, goal_id: u64) -> Result<(), GoalVaultError> {
        let mut goal = read_goal(&env, goal_id)?;
        goal.owner.require_auth();
        if goal.withdrawn {
            return Err(GoalVaultError::GoalWithdrawn);
        }
        if goal.emergency_requested_at == 0 {
            return Err(GoalVaultError::NoEmergencyRequested);
        }
        goal.emergency_requested_at = 0;
        write_persistent(&env, &DataKey::Goal(goal_id), &goal);
        env.events().publish(
            (symbol_short!("goal"), symbol_short!("emerg_can")),
            (goal_id, goal.owner.clone()),
        );
        Ok(())
    }

    pub fn get_goal(env: Env, goal_id: u64) -> Result<Goal, GoalVaultError> {
        read_goal(&env, goal_id)
    }

    pub fn goals_of(env: Env, owner: Address) -> Vec<u64> {
        let key = DataKey::GoalsOf(owner);
        let ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or(Vec::new(&env));
        if env.storage().persistent().has(&key) {
            env.storage()
                .persistent()
                .extend_ttl(&key, EXTEND_MIN, EXTEND_TO);
        }
        ids
    }

    /// The proof record written when a goal was opened, or `None` while the
    /// goal is still running.
    pub fn get_certificate(env: Env, goal_id: u64) -> Option<Certificate> {
        let key = DataKey::Certificate(goal_id);
        let cert: Option<Certificate> = env.storage().persistent().get(&key);
        if cert.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, EXTEND_MIN, EXTEND_TO);
        }
        cert
    }
}
