#!/bin/bash
docker rm -f specs-3dgen >/dev/null 2>&1; tmux kill-session -t specs3d 2>/dev/null; echo stopped
