# 0004: A proof before the secret does not protect the secret
Status: proposed
Date: 2026-11-30
Area: src/core/handshake.js, src/core/routelink.js, src/core/routing.js

Observed failure: A linked PC was asked to prove itself before it was sent the key, yet a machine that only passed messages on received the key.
Root cause: The proof was not tied to the connection that carried the secret, so it could be forwarded from the real PC.
Evidence: A review relayed it on loopback and pressed Next with the stolen key. The relay test now finds no key, command or sound in what it carried.
Correction: The connection itself is made with the key (TLS, ECDHE-PSK). The key is never sent. Relay and changed-byte tests in test/routelink.test.js.
Lesson: Never send a secret to prove it is known: make the connection with it, and test with a relay in the middle.
Promoted to: test (test/routelink.test.js)
Approved by: (the owner, when adopted)
