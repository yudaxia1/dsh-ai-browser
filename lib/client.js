window.__ModuleLoader__.load({ id: "dsh-browser-studio", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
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
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/host/client-entry.mjs
var client_entry_exports = {};
__export(client_entry_exports, {
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(client_entry_exports);
var import_react = require("react");
var name = "browser-studio-client";
var inject = ["slots", "sidebarRight", "sidebarRightTabs", "locale"];
var TAB_ID = "dsh-browser-studio";
var NAMESPACE = "browserStudio";
var COPY = {
  zh: { title: "\u822A\u8FF9", description: "\u6D4F\u89C8\u5668\u4EFB\u52A1\u3001\u6765\u6E90\u8BC1\u636E\u4E0E\u7814\u7A76\u4EA4\u4ED8", frame: "\u822A\u8FF9\u6D4F\u89C8\u5668\u4EFB\u52A1\u5DE5\u4F5C\u53F0", open: "\u6253\u5F00\u822A\u8FF9" },
  en: { title: "Browser Studio", description: "Browser tasks, source evidence and research notes", frame: "Browser Studio task workbench", open: "Open Browser Studio" }
};
function apply(ctx) {
  const t = ctx.locale.bind(NAMESPACE);
  ctx.effect(() => ctx.locale.register(NAMESPACE, COPY), "browser-studio.locale");
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: TAB_ID,
    kind: "browser-studio",
    title: () => t("title"),
    keepMounted: true,
    guide: [{ id: "new", order: 35, title: () => t("title"), description: () => t("description") }]
  }), "browser-studio.tab-type");
  const Body = ({ sessionId }) => (0, import_react.createElement)("iframe", {
    src: `/browser-studio/?sessionId=${encodeURIComponent(sessionId)}`,
    title: t("frame"),
    style: { display: "block", width: "100%", height: "100%", minHeight: 400, border: 0, background: "transparent" },
    referrerPolicy: "same-origin"
  });
  const HeaderAction = ({ sessionId }) => (0, import_react.createElement)("button", {
    type: "button",
    title: t("open"),
    "aria-label": t("open"),
    onClick: () => ctx.sidebarRight.openTabIn(sessionId, "browser-studio")
  }, t("title"));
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
