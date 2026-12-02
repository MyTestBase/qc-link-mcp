# Not a repo — a stand-in for one

`903-badsibling` exists to prove the validator still catches a `sibling_spec` that points at a
cross-repo half which was renamed, moved or never created.

Since the validator now distinguishes **"the sibling repo is not checked out"** (skip — the normal
case in CI, where only one repo is present) from **"the sibling repo is here but the spec is
missing"** (error — real drift), the fixture needs a sibling repo that *exists*. This directory is
it. `903-badsibling` points at `999-nope` underneath it, which deliberately does not exist.

Deleting this directory would silently turn `903-badsibling` green for the wrong reason, which is
exactly the rot the fixture suite exists to prevent.

`905-siblingrepoabsent` covers the other half: it points at a sibling repo that is genuinely absent
and must pass.
