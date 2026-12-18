import { TaskListWorkspace } from "@/components/tasks/task-list-workspace";

export default function AllTasksPage() {
  return (
    <TaskListWorkspace
      view="all"
      title="All Tasks"
      description="Complete workspace list across statuses and priorities."
      emptyTitle="No matching tasks"
      emptyDescription="Try clearing active search filters or create your first task above."
    />
  );
}
