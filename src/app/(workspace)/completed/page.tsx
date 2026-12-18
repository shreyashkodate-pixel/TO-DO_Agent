import { TaskListWorkspace } from "@/components/tasks/task-list-workspace";

export default function CompletedPage() {
  return (
    <TaskListWorkspace
      view="completed"
      title="Completed"
      description="Finished tasks preserved for reference or reopening."
      emptyTitle="No completed tasks"
      emptyDescription="Tasks you mark complete will appear here."
    />
  );
}
