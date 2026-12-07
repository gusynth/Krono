use rodio::{Decoder, OutputStream, Sink};
use std::io::Cursor;
use std::sync::mpsc;
use std::time::Duration;

const COMPLETE_WAV: &[u8] = include_bytes!("../../../assets/desktop/complete.wav");

pub fn play_completion_sound(volume: f64) -> &'static str {
    if !volume.is_finite() || volume <= 0.0 || volume > 1.0 {
        return "failed";
    }
    let vol = volume as f32;
    let (tx, rx) = mpsc::sync_channel::<bool>(1);

    std::thread::spawn(move || {
        if let Ok((_stream, stream_handle)) = OutputStream::try_default() {
            if let Ok(sink) = Sink::try_new(&stream_handle) {
                if let Ok(source) = Decoder::new(Cursor::new(COMPLETE_WAV)) {
                    sink.set_volume(vol);
                    sink.append(source);
                    let _ = tx.send(true);
                    sink.sleep_until_end();
                    return;
                }
            }
        }
        #[cfg(target_os = "linux")]
        {
            let started = spawn_linux_fallback(vol);
            let _ = tx.send(started);
        }
        #[cfg(not(target_os = "linux"))]
        {
            let _ = tx.send(false);
        }
    });

    match rx.recv_timeout(Duration::from_millis(800)) {
        Ok(true) => "finished",
        _ => "failed",
    }
}

#[cfg(target_os = "linux")]
fn spawn_linux_fallback(volume: f32) -> bool {
    use std::fs;
    use std::process::{Command, Stdio};
    let tmp = std::env::temp_dir().join("krono-complete.wav");
    if !tmp.exists() && fs::write(&tmp, COMPLETE_WAV).is_err() {
        return false;
    }
    if let Ok(mut child) = Command::new("pw-play")
        .args(["--volume", &format!("{volume:.3}")])
        .arg(&tmp)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        return true;
    }
    let pa_vol = ((volume * 65536.0).round() as i32).clamp(0, 65536);
    if let Ok(mut child) = Command::new("paplay")
        .arg(format!("--volume={pa_vol}"))
        .arg(&tmp)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        return true;
    }
    false
}
