#!/bin/bash
# Start the WorldPatch service (Qwen-Image-Edit-2509 nunchaku + SHARP splats) in tmux session "worldpatch".
# Container "specs-worldpatch" (network alias "specs-sharp" so the 8188 service can proxy to it), 127.0.0.1:8189 only.
D=/root/experiments/specs-3dgen
docker network inspect specs-net >/dev/null 2>&1 || docker network create specs-net >/dev/null
docker rm -f specs-worldpatch specs-sharp >/dev/null 2>&1
tmux kill-session -t worldpatch 2>/dev/null; tmux kill-session -t specs-sharp 2>/dev/null
mkdir -p $D/worldpatch/outputs
# Optional OpenRouter key (edit_provider/llm_provider=openrouter): export OPENROUTER_API_KEY before running this script.
# It is handed to tmux/docker through the environment only (never written to a file).
OR_TMUX=(); OR_DOCKER=""
if [ -n "$OPENROUTER_API_KEY" ]; then OR_TMUX=(-e "OPENROUTER_API_KEY=$OPENROUTER_API_KEY"); OR_DOCKER="-e OPENROUTER_API_KEY"; fi
tmux new-session -d -s worldpatch "${OR_TMUX[@]}" "docker run $OR_DOCKER --rm --name specs-worldpatch --network specs-net --network-alias specs-sharp \
  --gpus all --shm-size 8g -p 127.0.0.1:8189:8189 \
  -e HF_HOME=/hf_cache -e OUT_DIR=/outputs -e EDIT_BLOCKS_ON_GPU=${EDIT_BLOCKS_ON_GPU:-1} \
  -v $D/hf_cache:/hf_cache -v $D/sharp/torch_cache:/torch_cache -v $D/worldpatch/outputs:/outputs -v $D/worldpatch/app:/app \
  specs-worldpatch:latest uvicorn worldpatch_app:app --host 0.0.0.0 --port 8189 2>&1 | tee -a $D/worldpatch/service.log"
echo "started; logs: tmux attach -t worldpatch  or  tail -f $D/worldpatch/service.log"
