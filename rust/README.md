# Rust keyword candidate matcher

The lockfile, manifest and Rust library are from [the original module](https://github.com/thepick/userscripts/tree/0b498c8941882ccca94ce2803e473d7ae8f194d6/docs/content-manager-wasm), licensed under MIT. The private build verifies and embeds the existing v5 module from candidates.base64 once. No new Rust dependencies or target installation are needed.

To build from this directory:

```sh
rustup target add --toolchain 1.95.0 wasm32-unknown-unknown
cargo +1.95.0 build --locked --release --target wasm32-unknown-unknown
```

The result is `target/wasm32-unknown-unknown/release/reddit_filter_candidates.wasm`. Its Base64 encoding is embedded as `candidateWasmPayload` in each userscript. The SHA-256 of the tested bytes embedded in version 5.0 is `b5a4fb18fa367ca51399bc94b3ec0cdb9b9f5c5ada85a935c68cc99af52e82b4`. Source paths in compiler-generated diagnostics can affect the binary hash across build directories.
