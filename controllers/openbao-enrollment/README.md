# OpenBao enrollment controller — Fabric-owned source

This is Fabric’s fail-closed issuer core. It validates token-free enrollment requests against protected profiles and plans only issuance, rotation, denial, or revocation. A request cannot choose an OpenBao policy, token role, path, endpoint, or arbitrary Secret target.

It is source preparation only. No controller deployment, Argo activation, credential, OpenBao mutation, or runtime ownership change is enabled by this directory.

```bash
PYTHONPATH=src python3 -m unittest discover -v -s tests
PYTHONPATH=src python3 -m compileall -q src
```
