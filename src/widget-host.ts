import { runWidgetHost } from "@dp-bohrium/widget-sdk";
import * as widget from "./widget.ts";

runWidgetHost(widget, {
  events: { onError: (error) => console.error("Widget 协议错误", error) },
  onStartupError: (error) => {
    document.body.textContent = "Widget 初始化失败：" + error.message;
    console.error("Widget 初始化失败", error);
  },
});
