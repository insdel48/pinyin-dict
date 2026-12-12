declare class AudioWorkletProcessor {
  port: MessagePort
}
declare function registerProcessor(name: string, ctor: typeof AudioWorkletProcessor): void
class Capture extends AudioWorkletProcessor {
  private buffer = new Float32Array(640)
  private pos = 0
  process(inputs: Float32Array[][]) {
    const channel = inputs[0][0]
    if (channel)
      for (const sample of channel) {
        this.buffer[this.pos++] = sample
        if (this.pos === 640) {
          this.port.postMessage(this.buffer, [this.buffer.buffer])
          this.buffer = new Float32Array(640)
          this.pos = 0
        }
      }
    return true
  }
}
registerProcessor('capture', Capture)
