"use client";
import { useApp, useLoad, type Row } from "@/lib/app";
import { AppHead } from "@/components/pills";
import { TaskItems } from "@/components/task-list";
import { Card } from "@/components/ui";
export default function Tasks() {
  const { me } = useApp(); const { data, error, reload } = useLoad<Row[]>(["receptionist", "nurse", "admin"].includes(me!.role) ? "/tasks" : null, 30000);
  return <><AppHead title="Open tasks" sub="Things waiting for a person. Mark each one done when it is handled." /><Card>{["receptionist", "nurse", "admin"].includes(me!.role) ? <TaskItems tasks={data} error={error} reload={reload} /> : "Your role does not allow this action."}</Card></>;
}
