import { TaskListWorkspace } from "@/components/tasks/task-list-workspace";

export default function InboxPage() {
  return (
    <TaskListWorkspace
      view="inbox"
      title="Inbox"
      description="Newly captured items waiting to be organized or scheduled."
      emptyTitle="Inbox zero"
      emptyDescription="Capture quick thoughts above whenever something comes to mind."
    />
  );
}
