FROM specs-sharp:latest
RUN pip install "diffusers==0.36.0" "transformers>=4.57,<5" accelerate sentencepiece protobuf einops peft safetensors "huggingface_hub>=0.35,<1.0" requests \
 && pip install --no-deps "https://github.com/nunchaku-tech/nunchaku/releases/download/v1.3.0dev20260306/nunchaku-1.3.0.dev20260306%2Bcu12.8torch2.8-cp313-cp313-linux_x86_64.whl" \
 && python -c "import torch, diffusers, transformers; print(torch.__version__, diffusers.__version__, transformers.__version__)"
WORKDIR /app
RUN pip install faster-whisper python-multipart
ENV LD_LIBRARY_PATH=/usr/local/lib/python3.13/site-packages/nvidia/cublas/lib:/usr/local/lib/python3.13/site-packages/nvidia/cudnn/lib
RUN pip install torchaudio==2.8.0 torchlibrosa librosa soundfile pydantic \
 && pip install --no-deps "git+https://github.com/declare-lab/TangoFlux.git" \
 && python -c "import torch, diffusers; print(torch.__version__, diffusers.__version__)"
RUN pip install "datasets<4" pyyaml "huggingface_hub>=0.35,<1.0" && python -c "import tangoflux"
