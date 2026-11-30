//! Embeds a short build id: `FLLARE_BUILD` if set (Docker builds), else the git commit, else "dev".
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-env-changed=FLLARE_BUILD");
    println!("cargo:rerun-if-changed=../../.git/HEAD");
    let id = std::env::var("FLLARE_BUILD")
        .ok()
        .filter(|v| !v.is_empty())
        .or_else(|| {
            Command::new("git")
                .args(["rev-parse", "--short=8", "HEAD"])
                .output()
                .ok()
                .filter(|o| o.status.success())
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        })
        .unwrap_or_else(|| "dev".into());
    println!("cargo:rustc-env=FLLARE_BUILD_ID={id}");
}
