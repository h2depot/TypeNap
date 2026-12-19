//! Tauri commands for sound effect playback and loading.

use super::sound_loader;
use super::sound_runner;

#[tauri::command]
pub async fn run_sound_effect(volume: Option<f32>) -> Result<(), String> {
    sound_runner::play_sound(volume.unwrap_or(1.0))
}

#[tauri::command]
pub async fn run_enter_sound_effect(volume: Option<f32>) -> Result<(), String> {
    sound_runner::play_enter_sound(volume.unwrap_or(1.0))
}

#[tauri::command]
pub async fn load_wavfile(se_theme: String) -> Result<(), String> {
    let data = sound_loader::load_wavfile(se_theme)?;
    sound_runner::set_sound_data(data)
}
