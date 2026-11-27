// OpenCV generates WASM bindings in this dedicated worker. Scope its policy to this worker only.
export const paddleWorkerPolicy = "default-src 'none'; script-src blob: 'unsafe-eval'; connect-src blob: data: https://cdn.jsdelivr.net/npm/ https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/; worker-src 'none';";
