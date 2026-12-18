import { TaskListWorkspace } from "@/components/tasks/task-list-workspace";

export default function TodayPage() {
  return (
    <TaskListWorkspace
      view="today"
      title="Today"
      description="Commitments scheduled or due before the end of today."
      emptyTitle="Clear slate for today"
      emptyDescription="Add a task above or pull an item from Pending into today's focus."
    />
  );
}
