/// <reference path="../../termo.d.ts" />
import { useState } from "react";
import { Button, Heading, Row, Stack, Text, type PanelProps } from "@termo/extension/panel";
import { getCount, incrementCount } from "../backend";

export function Panel({ threadId }: PanelProps) {
  const [count, setCount] = useState(() => getCount());

  return (
    <Stack gap="md">
      <Heading level={2}>{"Starter Extension"}</Heading>
      <Text tone="muted">{threadId ? `当前 Thread：${threadId}` : "组件面板已就绪"}</Text>
      <Row gap="sm" align="center">
        <Text>点击次数：{count}</Text>
        <Button onPress={() => setCount(incrementCount())}>加一</Button>
      </Row>
    </Stack>
  );
}
