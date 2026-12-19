window.__ModuleLoader__.load({ id: "dsh-browser-studio", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/host/client-entry.mjs
var client_entry_exports = {};
__export(client_entry_exports, {
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(client_entry_exports);
var import_react3 = __toESM(require("react"), 1);

// src/host/remote-client.mjs
var clientInject = ["connection"];
var ENDPOINT = "browser-studio/execute";
function createRemote(ctx) {
  return async (sessionId, action, input = {}) => {
    let result;
    try {
      result = await ctx.connection.rpc.call("/api", ENDPOINT, { sessionId, action, input });
    } catch {
      throw Object.assign(new Error("DSH \u8FDE\u63A5\u4E0D\u53EF\u7528\uFF0C\u8BF7\u91CD\u65B0\u6253\u5F00\u4FA7\u680F\u5E76\u68C0\u67E5\u4EFB\u52A1\u72B6\u6001\u3002"), { code: "CONNECTION_FAILED" });
    }
    if (!result.ok) {
      throw Object.assign(new Error(result.error.message), { code: result.error.code });
    }
    return result.value;
  };
}

// src/client/session.mjs
function composer(ctx, sessionId) {
  function binding() {
    const current = ctx.sessions.binding(sessionId);
    if (!current || current.sessionId !== sessionId) throw new Error("\u8BF7\u56DE\u5230\u539F DSH \u4F1A\u8BDD\u3002");
    return current;
  }
  return {
    draft() {
      const owner = binding();
      const input = ctx.conversation.input;
      const result = input.requestDraftInitialization(owner, {
        prompt: "\u8BF7\u7528\u822A\u8FF9\u7684 studio_* \u5DE5\u5177\u6253\u5F00 https://example.com\uFF0C\u6458\u5F55\u4E00\u6BB5\u539F\u6587\u5E76\u6CE8\u660E\u6765\u6E90\u3002\u9047\u5230\u9700\u8981\u6211\u64CD\u4F5C\u7684\u6B65\u9AA4\u65F6\uFF0C\u8BF7\u6682\u505C\u5E76\u4EA4\u7ED9\u6211\u3002",
        whenDraftExists: "keep"
      });
      if (result === "blocked") throw new Error("\u8F93\u5165\u6846\u6B63\u5728\u5904\u7406\u6D88\u606F\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
      input.for(owner.ctx).focus();
      return result === "applied" ? "\u793A\u4F8B\u5DF2\u653E\u5165 DSH \u8F93\u5165\u6846\uFF0C\u53EF\u7F16\u8F91\u540E\u53D1\u9001\u3002" : "\u5DF2\u4FDD\u7559\u4F60\u539F\u6765\u7684\u8349\u7A3F\u3002";
    },
    async continueTask(task) {
      if (!/^[a-f0-9-]{36}$/i.test(task.id) || task.controller !== "agent" || task.status !== "running") throw new Error("\u8BF7\u5148\u68C0\u67E5\u4EFB\u52A1\u63A7\u5236\u6743\u3002");
      const text = "\u5DF2\u5B8C\u6210\u624B\u52A8\u64CD\u4F5C\u3002\u8BF7\u7528 studio_task_get \u68C0\u67E5\u4EFB\u52A1 " + task.id + "\uFF0C\u518D\u7528 studio_browser_observe \u91CD\u65B0\u67E5\u770B\u5F53\u524D\u6807\u7B7E\u9875\uFF0C\u7EE7\u7EED\u4E4B\u524D\u7684\u4EFB\u52A1\u3002";
      const result = await binding().session.prompt([{ type: "text", text }], "queue");
      if (!result.ok) throw new Error("DSH \u672A\u63A5\u6536\u7EE7\u7EED\u6D88\u606F\u3002");
    }
  };
}
function createMonitor(read, onOpen, interval = 500) {
  let snapshot = { tasks: [], loaded: false, error: null };
  const listeners = /* @__PURE__ */ new Set(), readers = /* @__PURE__ */ new Set(), seen = /* @__PURE__ */ new Set();
  let timer, flight, followUp;
  function publish(change) {
    snapshot = { ...snapshot, ...change };
    for (const listener of [...listeners, ...readers]) listener();
  }
  function checkTasks(tasks) {
    const previous = snapshot.loaded;
    let next;
    for (const task of tasks) {
      if (task.status !== "running" || !task.page?.live || task.transferring) continue;
      const waiting = task.reason && !task.completed && task.controller === "human";
      const key = waiting ? task.id + "/" + task.controlEpoch : task.id;
      if (!seen.has(key)) next ??= task;
      seen.add(task.id);
      seen.add(key);
    }
    return previous && !document.hidden && (listeners.size || readers.size) && next;
  }
  async function update() {
    try {
      const result = await read(snapshot.revision);
      if (!result.unchanged) {
        const next = checkTasks(result.tasks);
        publish({ tasks: result.tasks, revision: result.revision, error: null, loaded: true });
        if (next) onOpen(next);
      } else if (snapshot.error) publish({ error: null });
    } catch (error) {
      if (!snapshot.error) publish({ error: error.message });
    }
  }
  function refresh() {
    if (flight) {
      followUp ??= flight.then(() => {
        followUp = void 0;
        return listeners.size && !document.hidden ? refresh() : void 0;
      });
      return followUp;
    }
    clearTimeout(timer);
    flight = update().finally(() => {
      flight = void 0;
      if (listeners.size && !document.hidden) timer = setTimeout(refresh, interval);
    });
    return flight;
  }
  function visible() {
    if (!document.hidden) void refresh();
    else clearTimeout(timer);
  }
  return {
    get: () => snapshot,
    refresh,
    watch(listener) {
      readers.add(listener);
      return () => readers.delete(listener);
    },
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        document.addEventListener("visibilitychange", visible);
        visible();
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          clearTimeout(timer);
          document.removeEventListener("visibilitychange", visible);
        }
      };
    }
  };
}

// src/client/panel.jsx
var import_react2 = __toESM(require("react"), 1);

// src/client/live.jsx
var import_react = __toESM(require("react"), 1);

// src/client/live-input.mjs
var keys = /* @__PURE__ */ new Set(["Enter", "Escape", "Backspace", "Delete", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);
function remoteKey({ key, altKey, ctrlKey, metaKey, shiftKey }) {
  if (altKey) return;
  if (ctrlKey || metaKey) {
    if (!shiftKey && /^[az]$/i.test(key)) return "ControlOrMeta+" + key.toUpperCase();
    return;
  }
  if (shiftKey) return key === "Tab" ? "Shift+Tab" : void 0;
  return keys.has(key) ? key : void 0;
}
function imagePoint(image, event) {
  const rect = image.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  if (x >= 0 && y >= 0 && x < 1 && y < 1) return { x, y };
}
var clamp = (value) => Math.max(-2e3, Math.min(2e3, Math.round(value)));
function wheelEvent(image, event) {
  const point = imagePoint(image, event);
  if (!point) return;
  const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? image.clientHeight : 1;
  const deltaX = clamp(event.deltaX * factor);
  const deltaY = clamp(event.deltaY * factor);
  if (deltaX || deltaY) return { type: "wheel", ...point, deltaX, deltaY };
}
function liveSession({ call, taskId, controlEpoch, draw, fail, editable, onNavigate, onStale }) {
  const scope = { taskId, controlEpoch };
  let seq, after, documentKey, timer, pending = false, stopped = false, sending = false;
  let still = 0;
  const queue = [];
  function close() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    queue.length = 0;
    if (pending || seq) void call("releaseView", scope).catch(() => {
    });
  }
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  }
  function enqueue(event) {
    if (stopped || !editable || !seq || !event) return false;
    const pointer = event.type === "click" || event.type === "drag";
    if (pointer && (sending || !after || queue.length)) return false;
    const last = queue.at(-1);
    if (event.type === "text" && last?.type === "text" && last.text.length + event.text.length <= 4096) {
      last.text += event.text;
    } else if (event.type === "wheel" && last?.type === "wheel" && Math.abs(event.x - last.x) < 0.035 && Math.abs(event.y - last.y) < 0.035) {
      last.deltaX = clamp(last.deltaX + event.deltaX);
      last.deltaY = clamp(last.deltaY + event.deltaY);
      if (!last.deltaX && !last.deltaY) queue.pop();
    } else if (queue.length < 32) {
      queue.push({ ...event, seq: after });
    } else {
      close();
      fail({ code: "INPUT_BACKLOG" });
      return false;
    }
    if (!pending) {
      if (pointer || event.type === "key") schedule(0);
      else if (!last) schedule(event.type === "wheel" ? 12 : 24);
    }
    return true;
  }
  async function run() {
    if (stopped || pending) return;
    pending = true;
    let wait = 0;
    try {
      if (queue.length && after) {
        const { seq: seen, ...event } = queue.shift();
        sending = true;
        const result = await call("interact", { ...scope, seq: seen, event });
        if (!result?.ok) throw new Error();
        after = void 0;
        still = 0;
        for (const item of queue) item.seq = void 0;
      } else {
        const started = performance.now();
        const frame = await call("frame", after ? { ...scope, after } : scope);
        if (stopped) return;
        if (!frame?.unchanged) {
          if (!Number.isSafeInteger(frame?.seq) || frame.seq <= 0 || !frame.image) throw new Error();
          await draw(frame);
          if (stopped) return;
          const current = frame.documentKey ?? JSON.stringify([frame.label, frame.host]);
          if (seq && documentKey !== current) {
            const dropped = queue.length > 0;
            queue.length = 0;
            onNavigate?.(dropped);
          }
          documentKey = current;
          seq = after = frame.seq;
          for (const item of queue) item.seq ??= seq;
        }
        still = frame?.unchanged && after ? Math.min(still + 1, 10) : 0;
        const cadence = frame?.mode === "capture" ? 145 : still <= 3 ? 33 : Math.min(180, 33 + (still - 3) * 24);
        wait = Math.max(4, cadence - (performance.now() - started));
      }
    } catch (error) {
      if (!stopped && sending && error?.code === "STALE_FRAME") {
        seq = after = void 0;
        queue.length = 0;
        onStale?.();
      } else if (!stopped) {
        close();
        fail(error, sending);
      }
    } finally {
      pending = sending = false;
      if (!stopped) schedule(queue.length && after ? 0 : wait);
    }
  }
  schedule(0);
  return { close, enqueue };
}

// src/client/live.jsx
var lostControl = /* @__PURE__ */ new Set(["CONTROL_LOST", "RUNTIME_DISCONNECTED", "TASK_NOT_FOUND", "TASK_STOPPED"]);
var viewErrors = {
  VIEW_UNAVAILABLE: "\u8BF7\u68C0\u67E5\u7F51\u9875\u662F\u5426\u53EF\u7528\uFF0C\u5E76\u5C06\u9875\u9762\u7F29\u653E\u6062\u590D\u4E3A\u9ED8\u8BA4\u503C\u3002",
  URL_BLOCKED: "\u5F53\u524D\u9875\u9762\u5730\u5740\u4E0D\u5728\u5141\u8BB8\u8303\u56F4\u5185\uFF0C\u5DF2\u505C\u6B62\u663E\u793A\u3002",
  TAB_UNAVAILABLE: "\u5F53\u524D\u6807\u7B7E\u9875\u5DF2\u5173\u95ED\u6216\u65E0\u6CD5\u67E5\u770B\u3002",
  INPUT_BACKLOG: "\u64CD\u4F5C\u79EF\u538B\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\u3002\u8BF7\u91CD\u65B0\u67E5\u770B\u9875\u9762\u3002"
};
var stop = (event) => event.stopPropagation();
var arrows = {
  back: ["\u540E\u9000", "m14 4-6 6 6 6"],
  forward: ["\u524D\u8FDB", "m7 4 6 6-6 6"],
  reload: ["\u5237\u65B0", "M16 9a6.4 6.4 0 1 0-.9 4M16 4v5h-5"]
};
function Pointer({ point }) {
  const [show, setShow] = (0, import_react.useState)(false);
  (0, import_react.useLayoutEffect)(() => {
    const elapsed = Date.now() - Date.parse(point?.at);
    if (!Number.isFinite(elapsed) || elapsed > 2500) {
      setShow(false);
      return;
    }
    setShow(true);
    const timeout = setTimeout(() => setShow(false), 2500 - Math.max(0, elapsed));
    return () => clearTimeout(timeout);
  }, [point?.at]);
  if (!show || !(point?.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return null;
  return /* @__PURE__ */ import_react.default.createElement("span", { key: point.at, "aria-hidden": "true", className: "studio-pointer", style: { left: point.x * 100 + "%", top: point.y * 100 + "%" } }, /* @__PURE__ */ import_react.default.createElement("svg", { width: "21", height: "24", viewBox: "0 0 21 24" }, /* @__PURE__ */ import_react.default.createElement("path", { d: "M2 2 18 13l-7 .6-3.7 7Z", stroke: "white", strokeWidth: "1.5", strokeLinejoin: "round", fill: "currentColor" })));
}
function LiveView({ task, call, monitor, visible, disabled, control }) {
  const editable = task.controller === "human";
  const enabled = visible && !disabled && !task.transferring && task.status === "running" && task.page?.live && (editable || task.controller === "agent");
  const rpc = (0, import_react.useRef)(call);
  const image = (0, import_react.useRef)(null), input = (0, import_react.useRef)(null), session = (0, import_react.useRef)(null);
  const composing = (0, import_react.useRef)(false);
  const pointer = (0, import_react.useRef)(null);
  const suppressClick = (0, import_react.useRef)(false);
  const [info, setInfo] = (0, import_react.useState)(null);
  const [error, setError] = (0, import_react.useState)("");
  const [zoom, setZoom] = (0, import_react.useState)(false);
  const [attempt, retry] = (0, import_react.useState)(0);
  (0, import_react.useLayoutEffect)(() => {
    rpc.current = call;
  }, [call]);
  (0, import_react.useLayoutEffect)(() => {
    const page = image.current;
    const field = input.current;
    function defocus() {
      if (pointer.current) suppressClick.current = true;
      pointer.current = null;
      composing.current = false;
      if (field) {
        field.value = "";
        field.blur();
      }
    }
    function clear() {
      session.current?.close();
      session.current = null;
      defocus();
      page.removeAttribute("src");
      setInfo(null);
    }
    function connect() {
      clear();
      if (!enabled || document.hidden) return;
      setError("");
      const live = liveSession({
        taskId: task.id,
        controlEpoch: task.controlEpoch,
        editable,
        call: (action, args) => rpc.current(action, args),
        onNavigate(dropped) {
          defocus();
          if (dropped) setError("\u9875\u9762\u5DF2\u5207\u6362\uFF0C\u5DF2\u53D6\u6D88\u5F85\u53D1\u9001\u7684\u64CD\u4F5C\u3002");
        },
        onStale() {
          defocus();
          page.removeAttribute("src");
          setInfo(null);
          setError("\u753B\u9762\u5DF2\u53D8\u5316\uFF0C\u64CD\u4F5C\u5DF2\u53D6\u6D88\u3002\u8BF7\u786E\u8BA4\u65B0\u753B\u9762\u540E\u518D\u64CD\u4F5C\u3002");
        },
        async draw({ image: data, mode, host: host2, label: label2 }) {
          const next = new Image();
          next.src = "data:image/jpeg;base64," + data;
          await next.decode();
          if (session.current !== live) return;
          page.src = next.src;
          setInfo((prev) => prev?.mode === mode && prev?.host === host2 && prev?.label === label2 ? prev : { mode, host: host2, label: label2 });
        },
        fail(failure, sending) {
          if (session.current !== live) return;
          clear();
          if (lostControl.has(failure?.code)) {
            setError("\u63A7\u5236\u6743\u5DF2\u53D8\u66F4\uFF0C\u753B\u9762\u5DF2\u6682\u505C\u3002");
            void monitor.refresh();
          } else if (Object.hasOwn(viewErrors, failure?.code)) {
            setError(viewErrors[failure.code]);
          } else {
            setError(sending ? "\u64CD\u4F5C\u7ED3\u679C\u672A\u786E\u8BA4\u3002\u8BF7\u91CD\u65B0\u67E5\u770B\u753B\u9762\uFF0C\u907F\u514D\u91CD\u590D\u64CD\u4F5C\u3002" : "\u753B\u9762\u8FDE\u63A5\u4E2D\u65AD\uFF0C\u5F85\u53D1\u9001\u7684\u64CD\u4F5C\u5DF2\u53D6\u6D88\u3002");
          }
        }
      });
      session.current = live;
    }
    function wheel(event) {
      if (!editable || !session.current || !page.hasAttribute("src") || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      session.current.enqueue(wheelEvent(page, event));
    }
    page.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("visibilitychange", connect);
    connect();
    return () => {
      document.removeEventListener("visibilitychange", connect);
      page.removeEventListener("wheel", wheel);
      clear();
    };
  }, [task.id, task.controlEpoch, enabled, editable, attempt, monitor]);
  function down(event) {
    if (!editable || !event.isPrimary || event.button !== 0 || !session.current) return;
    suppressClick.current = false;
    const point = imagePoint(event.currentTarget, event);
    if (!point) return;
    pointer.current = { point, id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function up(event) {
    const start = pointer.current;
    if (!start || event.pointerId !== start.id) return;
    pointer.current = null;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return;
    suppressClick.current = true;
    sendPointer(event, start.point);
  }
  function sendPointer(event, from) {
    if (!editable || !info || !session.current || !from && suppressClick.current) return;
    const point = imagePoint(event.currentTarget, event);
    if (!point) return;
    event.stopPropagation();
    const gesture = from ? { type: "drag", ...from, toX: point.x, toY: point.y } : { type: "click", ...point };
    if (!session.current.enqueue(gesture)) {
      input.current.blur();
      setError("\u4E0A\u4E00\u6B21\u64CD\u4F5C\u540E\u7684\u753B\u9762\u8FD8\u5728\u66F4\u65B0\uFF0C\u672C\u6B21\u64CD\u4F5C\u5DF2\u53D6\u6D88\u3002");
      return;
    }
    setError("");
    input.current.style.left = point.x * event.currentTarget.clientWidth + "px";
    input.current.style.top = point.y * event.currentTarget.clientHeight + "px";
    input.current.focus({ preventScroll: true });
  }
  function keyDown(event) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return;
    if (event.key === "F6") {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }
    const key = remoteKey(event);
    if (key) {
      event.preventDefault();
      session.current?.enqueue({ type: "key", key });
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() !== "v" || event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
    }
  }
  function text(value) {
    if (!value) return;
    if (value.length > 4096) {
      setError("\u5355\u6B21\u8F93\u5165\u6700\u591A 4096 \u4E2A\u5B57\u7B26\uFF0C\u672C\u6B21\u672A\u53D1\u9001\u3002");
      return;
    }
    setError("");
    session.current?.enqueue({ type: "text", text: value });
  }
  function sendText(event) {
    event.stopPropagation();
    if (composing.current || event.nativeEvent.isComposing) return;
    const field = event.currentTarget;
    const value = field.value;
    field.value = "";
    text(value);
  }
  const tabs = task.page.tabs ?? [];
  const label = info?.label || task.page.label;
  const active = tabs.find((tab) => tab.label === label) ?? tabs.find((tab) => tab.active);
  const host = info?.host || active?.title || task.page.title;
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "studio-live", "data-editable": editable }, /* @__PURE__ */ import_react.default.createElement("div", { className: "studio-live-bar" }, editable && /* @__PURE__ */ import_react.default.createElement("div", { className: "studio-nav" }, Object.entries(arrows).map(([command, [name2, path]]) => /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      key: command,
      type: "button",
      className: "studio-quiet",
      "aria-label": name2,
      title: name2,
      disabled: !enabled,
      onClick: () => control(command)
    },
    /* @__PURE__ */ import_react.default.createElement("svg", { viewBox: "0 0 20 20", width: "17", height: "17", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" }, /* @__PURE__ */ import_react.default.createElement("path", { d: path }))
  ))), /* @__PURE__ */ import_react.default.createElement("div", { className: "studio-address", title: active?.title || host }, /* @__PURE__ */ import_react.default.createElement("span", null, info ? host || "\u5F53\u524D\u9875\u9762" : error ? "\u753B\u9762\u5DF2\u6682\u505C" : "\u8F7D\u5165\u9875\u9762\u2026"), tabs.length > 1 && /* @__PURE__ */ import_react.default.createElement("label", { className: "studio-tabs", title: "\u6807\u7B7E\u9875" }, /* @__PURE__ */ import_react.default.createElement("svg", { width: "16", height: "16", viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.4", "aria-hidden": "true" }, /* @__PURE__ */ import_react.default.createElement("rect", { x: "2.5", y: "6", width: "11", height: "11", rx: "2" }), /* @__PURE__ */ import_react.default.createElement("path", { d: "M6 5V4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 17 4v8a1.5 1.5 0 0 1-1.5 1.5H14" })), tabs.length, editable && /* @__PURE__ */ import_react.default.createElement("select", { disabled: !enabled, "aria-label": "\u5207\u6362\u6807\u7B7E\u9875", value: active?.label ?? label, onChange: (event) => control("tab", event.target.value) }, tabs.map((tab) => /* @__PURE__ */ import_react.default.createElement("option", { key: tab.label, value: tab.label }, tab.title || tab.url || tab.label))))), info && /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "studio-quiet", "aria-pressed": zoom, onClick: () => setZoom(!zoom) }, zoom ? "\u9002\u5E94\u5BBD\u5EA6" : "\u653E\u5927"), !info && error && /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "studio-quiet", disabled: !enabled, onClick: () => retry(attempt + 1) }, "\u91CD\u65B0\u67E5\u770B")), /* @__PURE__ */ import_react.default.createElement("div", { className: "studio-live-stage", "data-zoom": zoom }, /* @__PURE__ */ import_react.default.createElement("div", { className: "studio-canvas" }, /* @__PURE__ */ import_react.default.createElement(
    "img",
    {
      ref: image,
      draggable: false,
      hidden: !info || !enabled,
      onClick: (event) => sendPointer(event),
      onPointerDown: down,
      onPointerUp: up,
      onPointerCancel: () => {
        pointer.current = null;
      },
      onContextMenu: (event) => event.preventDefault(),
      alt: "\u822A\u8FF9\u5F53\u524D\u7F51\u9875"
    }
  ), !editable && info && enabled && /* @__PURE__ */ import_react.default.createElement(Pointer, { point: task.pointer }), !info && !error && /* @__PURE__ */ import_react.default.createElement("div", { className: "studio-live-empty", "aria-hidden": "true" }), editable && /* @__PURE__ */ import_react.default.createElement(
    "textarea",
    {
      ref: input,
      disabled: !info || !enabled,
      "aria-label": "\u5411\u7F51\u9875\u8F93\u5165\uFF0C\u6309 F6 \u79BB\u5F00",
      rows: 1,
      autoComplete: "off",
      autoCorrect: "off",
      autoCapitalize: "off",
      spellCheck: false,
      onKeyDown: keyDown,
      onKeyUp: stop,
      onKeyPress: stop,
      onCompositionStart: (event) => {
        stop(event);
        composing.current = true;
      },
      onCompositionEnd: (event) => {
        composing.current = false;
        sendText(event);
      },
      onInput: sendText,
      onPaste: (event) => {
        stop(event);
        event.preventDefault();
        text(event.clipboardData.getData("text/plain"));
      }
    }
  ))), error && /* @__PURE__ */ import_react.default.createElement("p", { role: "alert" }, error), info && editable && /* @__PURE__ */ import_react.default.createElement("small", { className: "studio-hint" }, "\u70B9\u51FB\u7F51\u9875\u5373\u53EF\u8F93\u5165\u6216\u6EDA\u52A8\uFF0C\u6309 F6 \u9000\u51FA\u952E\u76D8\u64CD\u4F5C\u3002"));
}

// src/client/panel.jsx
function Compass({ size = 16 }) {
  return /* @__PURE__ */ import_react2.default.createElement("svg", { viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", strokeWidth: "1.6", "aria-hidden": "true" }, /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "12", cy: "12", r: "9.25" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "m16.7 7.3-3 6.4-6.4 3 3-6.4z", strokeLinejoin: "round" }), /* @__PURE__ */ import_react2.default.createElement("path", { d: "m10.3 10.3 3.4 3.4 3-6.4Z", fill: "currentColor", stroke: "none" }));
}
var names = {
  created: "\u5F00\u59CB\u4EFB\u52A1",
  navigated: "\u6253\u5F00\u9875\u9762",
  selectTab: "\u5207\u6362\u6807\u7B7E\u9875",
  fill: "\u586B\u5199\u9875\u9762\u5B57\u6BB5",
  evidence: "\u4FDD\u5B58\u539F\u6587",
  "evidence-removed": "\u79FB\u9664\u6458\u5F55",
  report: "\u5BFC\u51FA\u7B14\u8BB0",
  handoff: "\u6682\u505C AI",
  takeover: "\u63A5\u7BA1\u9875\u9762",
  resume: "\u4EA4\u8FD8 AI",
  stop: "\u505C\u6B62\u4EFB\u52A1",
  stopped: "\u8FDE\u63A5\u7ED3\u675F",
  recovered: "\u4FDD\u7559\u5386\u53F2\u8BB0\u5F55",
  error: "\u64CD\u4F5C\u9700\u8981\u68C0\u67E5",
  finish: "\u5B8C\u6210\u4EFB\u52A1",
  vision: "\u66F4\u6539\u770B\u56FE\u6743\u9650",
  move: "\u6D4F\u89C8\u9875\u9762",
  controlPage: "\u64CD\u4F5C\u9875\u9762",
  observe: "\u67E5\u770B\u9875\u9762",
  click: "\u70B9\u51FB\u9875\u9762"
};
var timeOf = (at) => new Date(at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
function site(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
function download({ markdown, filename }) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
function History({ task, busy, exportNotes }) {
  const sources = task.evidence ?? [];
  const timeline = task.timeline ?? [];
  return /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-history" }, !!sources.length && /* @__PURE__ */ import_react2.default.createElement("details", null, /* @__PURE__ */ import_react2.default.createElement("summary", null, "\u6765\u6E90 \xB7 ", sources.length), sources.map((item) => /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-quote", key: item.id }, /* @__PURE__ */ import_react2.default.createElement("strong", null, item.title || site(item.url)), /* @__PURE__ */ import_react2.default.createElement("small", null, site(item.url)), /* @__PURE__ */ import_react2.default.createElement("blockquote", null, item.quote), item.note && /* @__PURE__ */ import_react2.default.createElement("p", null, item.note))), /* @__PURE__ */ import_react2.default.createElement("button", { disabled: busy, onClick: exportNotes }, "\u5BFC\u51FA\u7B14\u8BB0")), !!timeline.length && /* @__PURE__ */ import_react2.default.createElement("details", null, /* @__PURE__ */ import_react2.default.createElement("summary", null, "\u6700\u8FD1\u64CD\u4F5C"), timeline.slice(-6).reverse().map((event) => /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-event", key: event.id }, /* @__PURE__ */ import_react2.default.createElement("time", null, timeOf(event.at)), /* @__PURE__ */ import_react2.default.createElement("span", null, event.type === "click" && event.message || names[event.type] || "\u4EFB\u52A1\u5DF2\u66F4\u65B0")))));
}
function Vision({ enabled, disabled, toggle }) {
  const [checking, setChecking] = (0, import_react2.useState)(false);
  const description = "\u5141\u8BB8 AI \u6309\u9700\u83B7\u53D6\u7F51\u9875\u622A\u56FE\uFF0C\u56FE\u7247\u5C06\u4F5C\u4E3A DSH \u9644\u4EF6\u53D1\u7ED9\u6A21\u578B\u3002\u4FA7\u680F\u9884\u89C8\u65E0\u9700\u5F00\u542F\u3002";
  return /* @__PURE__ */ import_react2.default.createElement(import_react2.default.Fragment, null, /* @__PURE__ */ import_react2.default.createElement(
    "button",
    {
      className: "studio-quiet studio-vision",
      disabled,
      type: "button",
      role: "switch",
      "aria-checked": !!enabled,
      "aria-label": "\u5141\u8BB8 AI \u770B\u56FE",
      title: enabled ? "\u5173\u95ED AI \u770B\u56FE" : description,
      onClick: () => enabled ? toggle() : setChecking(!checking)
    },
    /* @__PURE__ */ import_react2.default.createElement("svg", { width: "16", height: "16", viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.4", "aria-hidden": "true" }, /* @__PURE__ */ import_react2.default.createElement("path", { d: "M1.4 10Q10-2.5 18.6 10Q10 22.5 1.4 10Z" }), /* @__PURE__ */ import_react2.default.createElement("circle", { cx: "10", cy: "10", r: "2.7" })),
    "AI \u770B\u56FE",
    /* @__PURE__ */ import_react2.default.createElement("span", { className: "studio-toggle" })
  ), checking && !enabled && /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-permission" }, /* @__PURE__ */ import_react2.default.createElement("p", null, description), /* @__PURE__ */ import_react2.default.createElement("button", { disabled, className: "studio-primary", onClick: () => {
    setChecking(false);
    toggle();
  } }, "\u5141\u8BB8\u672C\u4EFB\u52A1\u770B\u56FE"), /* @__PURE__ */ import_react2.default.createElement("button", { className: "studio-quiet", onClick: () => setChecking(false) }, "\u53D6\u6D88")));
}
function Work({ task, tasks, select, busy, act, call, monitor, visible, exportNotes }) {
  const stopped = task.status === "stopped";
  const human = task.controller === "human";
  const pending = task.transferring || ["takeover", "resume", "stop", "controlPage"].includes(busy);
  const live = task.status === "running" && !!task.page?.live;
  const input = { taskId: task.id, controlEpoch: task.controlEpoch };
  const locked = !!busy || !!pending;
  const status = stopped ? task.completed ? "\u5DF2\u5B8C\u6210" : "\u5DF2\u505C\u6B62" : task.status === "failed" ? "\u9700\u8981\u68C0\u67E5" : pending ? busy === "controlPage" ? "\u6B63\u5728\u5207\u6362\u9875\u9762\u2026" : "\u6B63\u5728\u4EA4\u63A5\u2026" : human ? task.completed ? "\u5DF2\u5B8C\u6210 \xB7 \u4F60\u5728\u64CD\u4F5C" : "\u4F60\u5728\u64CD\u4F5C \xB7 AI \u5DF2\u6682\u505C" : task.activity || (live ? "AI \u6B63\u5728\u6D4F\u89C8" : "\u51C6\u5907\u6253\u5F00\u7F51\u9875\u2026");
  return /* @__PURE__ */ import_react2.default.createElement(import_react2.default.Fragment, null, /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-top" }, tasks.length > 1 ? /* @__PURE__ */ import_react2.default.createElement("select", { "aria-label": "\u5207\u6362\u4EFB\u52A1", value: task.id, disabled: locked, onChange: (e) => select(e.target.value) }, tasks.map((item) => /* @__PURE__ */ import_react2.default.createElement("option", { key: item.id, value: item.id }, item.title, item.status === "stopped" ? " \xB7 \u5DF2\u7ED3\u675F" : ""))) : /* @__PURE__ */ import_react2.default.createElement("h3", { title: task.title }, task.title), !stopped && /* @__PURE__ */ import_react2.default.createElement("button", { disabled: locked, className: "studio-quiet", onClick: () => act("stop", input) }, "\u505C\u6B62")), live && /* @__PURE__ */ import_react2.default.createElement(
    LiveView,
    {
      key: task.id + "/" + task.controlEpoch,
      task,
      call,
      monitor,
      visible,
      disabled: pending,
      control: (command, pageLabel) => act("controlPage", { ...input, command, ...pageLabel ? { pageLabel } : {} })
    }
  ), task.lastError && /* @__PURE__ */ import_react2.default.createElement("p", { role: "alert" }, task.lastError), live && human && !pending && task.reason && /* @__PURE__ */ import_react2.default.createElement("p", { className: "studio-reason" }, task.reason), /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-actions" }, /* @__PURE__ */ import_react2.default.createElement("span", { className: "studio-status", "data-state": stopped ? "off" : human ? "user" : "ai", title: status }, /* @__PURE__ */ import_react2.default.createElement("span", null, status)), live && !human && /* @__PURE__ */ import_react2.default.createElement("button", { className: "studio-primary", disabled: locked, onClick: () => act("takeover", input) }, "\u6211\u6765\u63A5\u7BA1"), live && human && /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-return" }, /* @__PURE__ */ import_react2.default.createElement("button", { className: "studio-primary", disabled: locked, onClick: () => act("resume", input) }, "\u4EA4\u8FD8 AI"), /* @__PURE__ */ import_react2.default.createElement("button", { disabled: locked, title: "\u4EA4\u8FD8\u5E76\u5728\u5F53\u524D DSH \u5BF9\u8BDD\u53D1\u9001\u7EE7\u7EED\u6D88\u606F", onClick: () => act("resume", input, true) }, "\u4EA4\u8FD8\u5E76\u7EE7\u7EED"))), live && human && /* @__PURE__ */ import_react2.default.createElement("small", null, "\u300C\u4EA4\u8FD8\u5E76\u7EE7\u7EED\u300D\u5C06\u5728\u5F53\u524D DSH \u5BF9\u8BDD\u53D1\u4E00\u6761\u6D88\u606F\u3002"), live && /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-privacy" }, /* @__PURE__ */ import_react2.default.createElement(Vision, { key: task.controlEpoch, enabled: task.visionEnabled, disabled: locked, toggle: () => act("vision", { ...input, enabled: !task.visionEnabled }) })), /* @__PURE__ */ import_react2.default.createElement(History, { task, busy: locked, exportNotes: () => exportNotes(input) }));
}
function Panel({ snapshot, monitor, tab, composer: composer2, call }) {
  const [available, setAvailable] = (0, import_react2.useState)();
  const [selected, select] = (0, import_react2.useState)();
  const [notice, notify] = (0, import_react2.useState)();
  const [busy, setBusy] = (0, import_react2.useState)("");
  const lock = (0, import_react2.useRef)(false);
  const { tasks, loaded, error } = snapshot;
  const current = tasks.find((item) => item.id === selected) ?? tasks.find((item) => item.status !== "stopped") ?? tasks[0];
  (0, import_react2.useEffect)(() => {
    if (!tab.visible || current) return;
    let valid = true;
    call("diagnostics").then((value) => {
      if (valid) setAvailable(value.browserAvailable);
    }, (failure) => {
      if (valid) notify({ error: true, text: failure.message });
    });
    return () => {
      valid = false;
    };
  }, [tab.visible, !!current, monitor]);
  (0, import_react2.useEffect)(() => {
    select(tab.navigation.params?.task ?? void 0);
  }, [tab.navigation.revision]);
  (0, import_react2.useEffect)(() => {
    notify(void 0);
  }, [selected]);
  async function run(name2, operation) {
    if (lock.current) return;
    lock.current = true;
    setBusy(name2);
    notify(void 0);
    try {
      await operation();
    } catch (failure) {
      notify({ error: true, text: failure.message });
    } finally {
      await monitor.refresh();
      lock.current = false;
      setBusy("");
    }
  }
  function act(action, input, send) {
    return run(action, async () => {
      const result = await call(action, input);
      if (action !== "resume") return;
      if (!send) {
        notify({ text: "\u5DF2\u4EA4\u8FD8\u63A7\u5236\u6743\uFF0C\u672A\u53D1\u9001\u6D88\u606F\u3002" });
        return;
      }
      try {
        await composer2.continueTask(result.task);
        notify({ text: "\u5DF2\u4EA4\u8FD8\u63A7\u5236\u6743\uFF0C\u7EE7\u7EED\u6D88\u606F\u5DF2\u53D1\u9001\u3002" });
      } catch {
        notify({ error: true, text: "\u5DF2\u4EA4\u8FD8\u63A7\u5236\u6743\uFF0C\u8BF7\u67E5\u770B\u539F\u5BF9\u8BDD\uFF0C\u786E\u8BA4\u7EE7\u7EED\u6D88\u606F\u662F\u5426\u9001\u8FBE\u3002" });
      }
    });
  }
  return /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-panel" }, (error || notice) && /* @__PURE__ */ import_react2.default.createElement("p", { className: "studio-notice", role: error || notice?.error ? "alert" : "status" }, error || notice?.text), current ? /* @__PURE__ */ import_react2.default.createElement(
    Work,
    {
      key: current.id,
      task: current,
      tasks,
      select,
      busy,
      act,
      call,
      monitor,
      visible: tab.visible,
      exportNotes: (input) => run("report", async () => download(await call("report", input)))
    }
  ) : loaded && /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-empty" }, /* @__PURE__ */ import_react2.default.createElement(Compass, { size: 38 }), /* @__PURE__ */ import_react2.default.createElement("h3", null, "\u5728\u5BF9\u8BDD\u91CC\u5F00\u59CB\u6D4F\u89C8"), /* @__PURE__ */ import_react2.default.createElement("p", null, "\u544A\u8BC9 AI \u8981\u67E5\u4EC0\u4E48\uFF0C\u822A\u8FF9\u4F1A\u5728\u8FD9\u91CC\u663E\u793A\u7F51\u9875\u3002\u9700\u8981\u4EB2\u81EA\u64CD\u4F5C\u65F6\uFF0C\u70B9\u300C\u6211\u6765\u63A5\u7BA1\u300D\u3002"), /* @__PURE__ */ import_react2.default.createElement("div", { className: "studio-sample" }, /* @__PURE__ */ import_react2.default.createElement("p", null, "\u6253\u5F00 example.com\uFF0C\u6458\u5F55\u4E00\u6BB5\u539F\u6587\u5E76\u6CE8\u660E\u6765\u6E90\u3002"), /* @__PURE__ */ import_react2.default.createElement("button", { disabled: !!busy, onClick: () => run("draft", () => notify({ text: composer2.draft() })) }, "\u586B\u5165 DSH \u5BF9\u8BDD")), available === false && /* @__PURE__ */ import_react2.default.createElement("p", { role: "alert" }, "\u672A\u68C0\u6D4B\u5230\u6D4F\u89C8\u5668\u3002\u8BF7\u68C0\u67E5\u8FD0\u884C DSH \u7684\u7535\u8111\u4E0A\u662F\u5426\u5DF2\u5B89\u88C5 Chrome \u6216 Edge\u3002")));
}

// src/client/styles.css
var styles_default = `.studio-launch, .studio-panel {
  --ink: var(--dsw-alias-label-primary, CanvasText);
  --muted: var(--dsw-alias-label-secondary, GrayText);
  --line: var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 14%, transparent));
  --soft: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 5%, transparent));
  --accent: #3366e2;
  --active: color-mix(in srgb, var(--accent) 74%, var(--ink));
  font-family: inherit;
  color: var(--ink);
}
.studio-panel { container-type: inline-size; width: 100%; height: 100%; padding: 0 13px 18px; overflow: auto; font-size: 13px; line-height: 1.55; overflow-wrap: anywhere; }
.studio-panel, .studio-panel * { box-sizing: border-box; }
.studio-launch, .studio-panel button, .studio-panel select {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; cursor: pointer;
  font: inherit; color: var(--ink); white-space: nowrap; background: transparent;
  border: 1px solid var(--line); border-radius: 8px; padding: 4px 11px; min-height: 31px;
  transition: background-color 100ms;
}
.studio-launch, .studio-panel button.studio-quiet {
  border: 0; color: var(--muted); font-size: 12px; padding: 2px 7px; min-height: 26px;
}
.studio-launch:hover, .studio-panel button:hover, .studio-panel select:hover { background: var(--soft); }
.studio-panel button.studio-primary { color: #fff; background: var(--accent); border-color: transparent; font-weight: 500; }
.studio-panel button.studio-primary:hover { background: #2854c4; }
.studio-panel :is(button,select):disabled { cursor: default; opacity: .55; }
.studio-panel :focus-visible, .studio-launch:focus-visible { outline: 2px solid var(--active); outline-offset: 1px; }
.studio-panel h3, .studio-panel p { margin: 0; }
.studio-panel h3 { font-size: 14px; font-weight: 580; }
.studio-panel p { color: var(--muted); margin-top: 7px; }
.studio-panel small, .studio-panel time { display: block; color: var(--muted); font-size: 12px; }
.studio-panel p[role="alert"] { color: var(--dsw-alias-label-error, #c45e43); }
.studio-panel .studio-notice { font-size: 12px; color: var(--active); }
.studio-panel .studio-top, .studio-panel .studio-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.studio-panel .studio-top { min-height: 40px; padding: 5px 0 2px; }
.studio-panel .studio-top :is(h3,select) { min-width: 0; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.studio-panel .studio-top select { border: 0; padding: 3px 5px; font-weight: 550; }
.studio-panel .studio-actions { margin: 10px 0 6px; flex-wrap: wrap; }
.studio-panel .studio-return { display: flex; gap: 6px; flex-wrap: wrap; }
.studio-panel .studio-status { display: flex; align-items: center; flex: 1 1 95px; min-width: 0; gap: 7px; color: var(--muted); font-size: 12px; }
.studio-panel .studio-status span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.studio-panel .studio-status::before { content: ''; width: 7px; height: 7px; flex: none; border-radius: 50%; background: currentColor; }
.studio-panel .studio-status[data-state="ai"]::before { background: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 11%, transparent); }
.studio-panel .studio-status[data-state="user"]::before { background: #1caa7c; }
.studio-panel .studio-reason { color: var(--ink); border-inline-start: 2px solid var(--active); padding-left: 8px; }
.studio-panel .studio-privacy { margin: 8px 0; }
.studio-panel button.studio-vision { margin-left: -5px; }
.studio-panel .studio-toggle { width: 23px; height: 14px; background: color-mix(in srgb, var(--ink) 25%, transparent); border-radius: 10px; padding: 2px; }
.studio-panel .studio-toggle::before { display: block; width: 10px; height: 10px; content: ''; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px #0002; }
.studio-panel [aria-checked="true"] .studio-toggle { background: var(--accent); }
.studio-panel [aria-checked="true"] .studio-toggle::before { margin-left: auto; }
.studio-panel .studio-permission p { margin: 3px 0 9px; }
.studio-panel .studio-history { margin-top: 12px; }
.studio-panel details { padding: 10px 0; border-top: 1px solid var(--line); }
.studio-panel summary { color: var(--muted); font-size: 12px; cursor: pointer; }
.studio-panel summary:hover { color: var(--ink); }
.studio-panel .studio-event { display: flex; gap: 12px; align-items: baseline; margin-top: 8px; }
.studio-panel time { font-variant-numeric: tabular-nums; flex: none; }
.studio-panel .studio-quote { margin: 10px 0; }
.studio-panel blockquote { margin: 5px 0; padding-left: 9px; border-left: 2px solid var(--line); }
.studio-panel .studio-empty { margin: clamp(36px, 15vh, 145px) auto 0; max-width: 315px; text-align: center; text-wrap: pretty; }
.studio-panel .studio-empty svg { color: var(--active); }
.studio-panel .studio-empty h3 { font-size: 17px; margin-top: 9px; }
.studio-panel .studio-sample { margin-top: 21px; border-top: 1px solid var(--line); padding-top: 12px; }
.studio-panel .studio-sample p { color: var(--ink); margin-bottom: 11px; }
@media (prefers-reduced-motion: reduce) {
  .studio-launch, .studio-panel :is(button,select) { transition: none; }
}
`;

// src/client/live.css
var live_default = `.studio-live { min-width: 0; }
.studio-live-bar { display: flex; align-items: center; gap: 6px; margin: 0 0 7px; min-height: 30px; color: var(--muted); font-size: 12px; }
.studio-live-bar .studio-nav { display: flex; align-items: center; }
.studio-panel .studio-nav button { padding: 3px 4px; color: var(--ink); }
.studio-live .studio-address { display: flex; align-items: center; justify-content: center; gap: 6px; flex: 1; min-width: 0; padding: 4px 8px; border-radius: 8px; background: var(--soft); }
.studio-live .studio-address > span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.studio-live .studio-tabs { position: relative; display: inline-flex; align-items: center; gap: 2px; font-variant-numeric: tabular-nums; }
.studio-live .studio-tabs:focus-within { outline: 2px solid var(--active); border-radius: 4px; }
.studio-live .studio-tabs select { position: absolute; inset: 0; padding: 0; border: none; width: 100%; min-height: 0; height: 100%; opacity: 0; }
.studio-live-stage { position: relative; overflow: auto; max-height: 68vh; border-radius: 9px; background: var(--soft); }
.studio-live-stage:has(img[src]) { border: 1px solid var(--line); }
.studio-live-stage:focus-within { outline: 2px solid var(--active); outline-offset: 1px; }
.studio-live .studio-canvas { position: relative; width: 100%; overflow: hidden; }
.studio-live-stage[data-zoom="true"] .studio-canvas { width: 180%; }
.studio-live-empty { aspect-ratio: 3/2; }
.studio-live img { display: block; width: 100%; max-width: none; height: auto; user-select: none; }
.studio-live img[hidden] { display: none; }
.studio-live[data-editable="true"] img { cursor: pointer; }
.studio-live textarea { position: absolute; left: 0; top: 0; opacity: 0; pointer-events: none; min-width: 0; min-height: 0; width: 1px; height: 1px; resize: none; border: 0; padding: 0; }
.studio-live .studio-hint { margin-top: 7px; }
.studio-live .studio-pointer { position: absolute; transform: translate(-2px,-2px); color: var(--accent); pointer-events: none; filter: drop-shadow(0 1px 2px #0005); }
.studio-live .studio-pointer::before { content: ''; position: absolute; top: -8px; left: -8px; border: 2px solid currentColor; border-radius: 50%; width: 20px; height: 20px; opacity: .5; }
@media (prefers-reduced-motion: no-preference) {
  .studio-live .studio-pointer::before { animation: studio-point .7s ease-out both; }
}
@keyframes studio-point { from { transform: scale(.5); } to { opacity: 0; transform: scale(2); } }
@container (max-width: 330px) {
  .studio-panel .studio-live-bar { gap: 2px; }
  .studio-panel .studio-nav button { padding: 2px; }
  .studio-panel .studio-status[data-state="user"] { flex-basis: 100%; }
}
`;

// src/host/client-entry.mjs
var name = "browser-studio-client";
var inject = ["slots", "sidebarRight", "sidebarRightTabs", "locale", "sessions", "conversation", ...clientInject];
var TAB_ID = "dsh-browser-studio";
var COPY = {
  zh: { title: "\u822A\u8FF9", description: "\u5728\u4FA7\u680F\u770B AI \u6D4F\u89C8\uFF0C\u968F\u65F6\u63A5\u7BA1\u5F53\u524D\u9875", open: "\u6253\u5F00\u822A\u8FF9\u4FA7\u680F", waiting: "\u7B49\u4F60\u63A5\u7BA1" },
  en: { title: "\u822A\u8FF9", description: "Watch and take control of the current tab here", open: "Open \u822A\u8FF9", waiting: "Your turn" }
};
var idle = () => () => {
};
function apply(ctx) {
  const t = ctx.locale.bind("browserStudio");
  const remote = createRemote(ctx);
  const monitors = /* @__PURE__ */ new WeakMap();
  function monitorFor(id) {
    const key = ctx.sessions.binding(id);
    function create() {
      return createMonitor(
        (revision) => remote(id, "list", { compact: true, revision: revision ?? null }),
        (task) => {
          if (ctx.sidebarRight.mounted.getSnapshot() === id) {
            ctx.sidebarRight.openTabIn(id, "browser-studio", { params: { task: task.id } });
          }
        }
      );
    }
    if (!key) return create();
    if (!monitors.has(key)) monitors.set(key, create());
    return monitors.get(key);
  }
  ctx.effect(() => {
    const style = document.createElement("style");
    style.textContent = styles_default + "\n" + live_default;
    document.head.append(style);
    return () => style.remove();
  }, "browser-studio.theme");
  ctx.effect(() => ctx.locale.register("browserStudio", COPY), "browser-studio.locale");
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: TAB_ID,
    kind: "browser-studio",
    title: () => t("title"),
    keepMounted: true,
    guide: [{ id: "new", order: 35, title: () => t("title"), description: () => t("description"), icon: Compass }]
  }), "browser-studio.tab-type");
  const Body = ({ sessionId, useTabInfo }) => {
    const { tab } = useTabInfo();
    const monitor = (0, import_react3.useMemo)(() => monitorFor(sessionId), [sessionId]);
    const snapshot = (0, import_react3.useSyncExternalStore)(tab.visible ? monitor.subscribe : idle, monitor.get);
    (0, import_react3.useEffect)(() => tab.actions.bindCommands({ refresh: () => void monitor.refresh() }), [tab.actions, monitor]);
    return import_react3.default.createElement(Panel, {
      key: sessionId,
      snapshot,
      monitor,
      tab,
      composer: composer(ctx, sessionId),
      call: (action, input) => remote(sessionId, action, input)
    });
  };
  const HeaderAction = ({ sessionId, useSession }) => {
    const running = useSession((session) => session.running);
    const monitor = (0, import_react3.useMemo)(() => monitorFor(sessionId), [sessionId]);
    const { tasks } = (0, import_react3.useSyncExternalStore)(running ? monitor.subscribe : monitor.watch, monitor.get);
    (0, import_react3.useEffect)(() => {
      if (!running) void monitor.refresh();
    }, [running, monitor]);
    const waiting = tasks.find((task) => task.controller === "human" && !task.completed && task.reason && task.status !== "stopped");
    return import_react3.default.createElement("button", {
      type: "button",
      className: "studio-launch",
      title: t("open"),
      "aria-label": t("open"),
      onClick: () => ctx.sidebarRight.openTabIn(sessionId, "browser-studio", { params: { task: waiting?.id ?? null } })
    }, import_react3.default.createElement(Compass), waiting ? t("waiting") : t("title"));
  };
  ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
    name: "sidebar.right.pane.tab",
    key: TAB_ID
  }, Body)), "browser-studio.tab-body");
  ctx.effect(() => ctx.slots.inject("conversation.session.header.actions", () => ctx.slots.register({
    name: "conversation.session.header.actions",
    id: TAB_ID,
    order: 85
  }, HeaderAction)), "browser-studio.header-action");
}

return module.exports;
} });
