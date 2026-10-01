# Tweekart image-search inference service (SigLIP 2, CPU by default).
#
#   docker build -t tweekart-image-search .
#   docker build --build-arg TORCH_INDEX=https://download.pytorch.org/whl/cu124 -t tweekart-image-search:gpu .
#   docker run --env-file .env -p 8100:8100 tweekart-image-search
#
# The model (pinned revision) is downloaded at build time so containers start
# without network access to Hugging Face and always serve the same weights.
FROM python:3.12-slim

ARG TORCH_INDEX=https://download.pytorch.org/whl/cpu
ARG MODEL_NAME=google/siglip2-base-patch16-224
ARG MODEL_REVISION=75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/models \
    HF_HUB_OFFLINE=1 \
    MODEL_NAME=${MODEL_NAME} \
    MODEL_REVISION=${MODEL_REVISION}

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir torch --index-url ${TORCH_INDEX} \
 && pip install --no-cache-dir -r requirements.txt

# Bake the model into the image (needs network at build time only).
RUN HF_HUB_OFFLINE=0 python -c "from transformers import AutoModel, AutoImageProcessor; \
AutoImageProcessor.from_pretrained('${MODEL_NAME}', revision='${MODEL_REVISION}', use_fast=False); \
AutoModel.from_pretrained('${MODEL_NAME}', revision='${MODEL_REVISION}')"

COPY app ./app
RUN useradd --create-home --uid 10001 svc && chown -R svc /app /models
USER svc

EXPOSE 8100
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8100/health', timeout=4).status == 200 else 1)"

# One worker per container (the model is loaded per worker); scale with replicas.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8100", "--workers", "1", "--timeout-keep-alive", "15"]
