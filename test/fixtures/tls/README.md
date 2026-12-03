# A throwaway certificate, for the suite only

`test/tls.test.js` needs a real certificate pair to prove that `src/tls.js` reads a subject and a
lifetime off the material, and that a key belonging to another certificate is refused. Generating one at
test time would need `openssl` on the runner; committing it keeps the suite hardware-free and
network-free, which is the rule every other test here follows.

- `cert.pem` - self-signed, `CN=videodyne-test`, ten years, `subjectAltName` for the name and for
  `203.0.113.7` (the documentation range). It is trusted by nothing and signs nothing.
- `key.pem` - the private key that matches `cert.pem`. It protects only the certificate above.
- `other-key.pem` - an unrelated key, used for the one test that proves a mismatched pair is refused at
  boot rather than at the first handshake.

Nothing here is a credential for a Videodyne server: no server ever loads these files, and `docs/` does
not mention them. Never add a certificate that protects anything real to this directory.
