/// <reference path="../../../termo.d.ts" />
import { useEffect, useState } from "react";
import { createBackendClient } from "@termo/extension/page";
import { extensionContract } from "../../contract";

const api = createBackendClient(extensionContract);

export function Page() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    void api.status().then((res) => setCount(res.count));
  }, []);

  return (
    <main style={{ padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <h1>{"Starter Extension"}</h1>
      <p>计数：{count}</p>
      <button
        type="button"
        onClick={() => {
          void api.increment().then((res) => setCount(res.count));
        }}
      >
        加一
      </button>
    </main>
  );
}
