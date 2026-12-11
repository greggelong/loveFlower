class SerialBridge {
  constructor(options = {}) {
    this.port = null;
    this.reader = null;
    this.keepReading = false;
    this.isConnected = false;

    this.baudRate = options.baudRate || 115200;
    this.board = options.board || 'ESP32';
    this.names = options.names || ['sensor0', 'sensor1', 'sensor2'];
    this.smoothing = options.smoothing ?? 0.14;

    this.rawValues = [];
    this.vars = {};
    this.smooth = {};

    this.onData = options.onData || (() => {});
    this.onStatus = options.onStatus || (() => {});
    this._rebuildVarMaps();
  }

  setVariableNames(nameList) {
    const cleaned = nameList
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    this.names = cleaned.length > 0 ? cleaned : ['sensor0'];
    this._rebuildVarMaps();
  }

  _rebuildVarMaps() {
    const nextVars = {};
    const nextSmooth = {};
    this.names.forEach((name) => {
      const prev = this.vars[name] ?? 0;
      const prevS = this.smooth[name] ?? prev;
      nextVars[name] = prev;
      nextSmooth[name] = prevS;

      if (!(name in this)) {
        Object.defineProperty(this, name, {
          enumerable: true,
          get: () => this.vars[name],
        });
      }
    });
    this.vars = nextVars;
    this.smooth = nextSmooth;
  }

  applyConfig(cfg = {}) {
    if (cfg.board) this.board = cfg.board;
    if (cfg.baudRate) this.baudRate = Number(cfg.baudRate);
    if (Array.isArray(cfg.variables)) this.setVariableNames(cfg.variables);
    if (typeof cfg.smoothing === 'number') this.smoothing = cfg.smoothing;
  }

  toConfigObject() {
    return {
      board: this.board,
      baudRate: this.baudRate,
      variables: [...this.names],
      smoothing: this.smoothing,
    };
  }

  setSimulatedValues(valuesArray) {
    if (this.isConnected) return;
    this.rawValues = valuesArray;
    this.names.forEach((name, idx) => {
      if (idx < valuesArray.length) {
        const val = valuesArray[idx];
        this.vars[name] = val;
        if (typeof val === 'number') {
          const curr = typeof this.smooth[name] === 'number' ? this.smooth[name] : val;
          this.smooth[name] = curr + (val - curr) * this.smoothing;
        }
      }
    });
  }

  async connect(customBaud) {
    if (!('serial' in navigator)) {
      this.onStatus('Web Serial unsupported (use Chrome, Edge, or Brave)');
      return false;
    }
    if (customBaud) this.baudRate = Number(customBaud);

    try {
      this.port = await navigator.serial.requestPort();
      await this.port.open({ baudRate: this.baudRate });
      this.keepReading = true;
      this.isConnected = true;
      this.onStatus(`Connected (${this.board} @ ${this.baudRate})`);
      this._readLoop();
      return true;
    } catch (err) {
      this.isConnected = false;
      this.onStatus(`Connect failed: ${err.message}`);
      return false;
    }
  }

  async disconnect() {
    this.keepReading = false;
    this.isConnected = false;
    try {
      if (this.reader) {
        await this.reader.cancel();
        this.reader.releaseLock();
        this.reader = null;
      }
      if (this.port) {
        await this.port.close();
        this.port = null;
      }
      this.onStatus('Disconnected');
    } catch (err) {
      this.onStatus(`Disconnect note: ${err.message}`);
    }
  }

  async _readLoop() {
    const decoder = new TextDecoderStream();
    const closedPromise = this.port.readable.pipeTo(decoder.writable).catch(() => {});
    this.reader = decoder.readable.getReader();
    let buffer = '';

    try {
      while (this.keepReading) {
        const { value, done } = await this.reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop();

        for (const line of lines) {
          this._parseLine(line.trim());
        }
      }
    } catch (err) {
      if (this.keepReading) {
        this.onStatus(`Read error: ${err.message}`);
      }
    } finally {
      if (this.reader) {
        this.reader.releaseLock();
        this.reader = null;
      }
      this.isConnected = false;
      await closedPromise;
    }
  }

  _parseLine(line) {
    if (!line) return;
    const parts = line.split(',').map((p) => p.trim());
    this.rawValues = parts.map((p) => {
      const num = Number(p);
      return p !== '' && !Number.isNaN(num) ? num : p;
    });

    this.names.forEach((name, idx) => {
      if (idx < this.rawValues.length) {
        const val = this.rawValues[idx];
        this.vars[name] = val;
        if (typeof val === 'number') {
          const curr = typeof this.smooth[name] === 'number' ? this.smooth[name] : val;
          this.smooth[name] = curr + (val - curr) * this.smoothing;
        } else {
          this.smooth[name] = val;
        }
      }
    });

    this.onData(this.vars, this.smooth, this.rawValues, line);
  }

  updateSmoothing() {
    this.names.forEach((name) => {
      const target = this.vars[name];
      if (typeof target === 'number') {
        const curr = typeof this.smooth[name] === 'number' ? this.smooth[name] : target;
        this.smooth[name] = curr + (target - curr) * this.smoothing;
      }
    });
  }
}

window.SerialBridge = SerialBridge;