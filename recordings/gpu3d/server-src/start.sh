#!/bin/bash
# Start the SPECS 3D-gen service in tmux session "specs3d" (container "specs-3dgen", 127.0.0.1:8188 only).
D=/root/experiments/specs-3dgen
[ -f $D/.tunnel.env ] && { set -a; . $D/.tunnel.env; set +a; }
docker network inspect specs-net >/dev/null 2>&1 || docker network create specs-net >/dev/null
docker rm -f specs-3dgen >/dev/null 2>&1
tmux kill-session -t specs3d 2>/dev/null
tmux new-session -d -s specs3d "docker run --rm --name specs-3dgen --env-file /root/experiments/specs-3dgen/.tunnel.env --network specs-net --gpus all --shm-size 8g \
  -p 127.0.0.1:8188:8188 \
  -e API_TOKEN=${API_TOKEN:-} -e HF_HOME=/hf_cache -e HY3DGEN_MODELS=/hf_cache/hy3dgen -e OUT_DIR=/outputs \
  -v $D/hf_cache:/hf_cache -v $D/hf_cache/u2net:/root/.u2net -v $D/outputs:/outputs -v $D/app:/app \
  specs-3dgen:latest uvicorn app:app --host 0.0.0.0 --port 8188 2>&1 | tee -a $D/service.log"
echo "started; logs: tmux attach -t specs3d  or  tail -f $D/service.log"
