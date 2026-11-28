// Prevents an extra console window on Windows desktop builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    scholarity_lib::run()
}
