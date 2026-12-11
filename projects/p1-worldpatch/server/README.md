# WorldPatch server snapshot

Copy of the GPU server code (`gpu:/root/experiments/specs-3dgen/worldpatch/`), saved with the client tag `good-v3.11`.
Keys come only from the environment (OPENROUTER_API_KEY etc.); the tunnel adds X-API-Key auth. Never commit keys here.
Restore: `scp server/worldpatch_app.py gpu:/root/experiments/specs-3dgen/worldpatch/app/ && ssh gpu docker restart specs-worldpatch`
