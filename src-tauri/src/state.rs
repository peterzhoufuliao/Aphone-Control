use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;
use tokio::sync::Semaphore;

use crate::adb::server::AdbServer;
use crate::adb::stream::{ControlSockets, StreamTokens};
use crate::scripts::runner::RunHandle;

pub const ADB_PERMITS: u32 = 12;

pub struct AppState {
    pub servers: Arc<Mutex<Vec<AdbServer>>>,
    pub stream_tokens: StreamTokens,
    pub control_sockets: ControlSockets,
    pub adb_semaphore: Arc<Semaphore>,
    pub script_runs: Arc<Mutex<HashMap<String, RunHandle>>>,
}

impl AppState {
    pub fn new(servers: Vec<AdbServer>) -> Self {
        Self {
            servers: Arc::new(Mutex::new(servers)),
            stream_tokens: crate::adb::stream::new_tokens(),
            control_sockets: crate::adb::stream::new_control_sockets(),
            adb_semaphore: Arc::new(Semaphore::new(ADB_PERMITS as usize)),
            script_runs: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}
