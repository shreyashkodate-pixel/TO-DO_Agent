import { TaskListWorkspace } from "@/components/tasks/task-list-workspace";

export default function TrashPage() {
  return (
    <TaskListWorkspace
      view="trash"
      title="Trash"
      description="Soft-deleted tasks available for recovery or permanent purge."
      emptyTitle="Trash is empty"
      emptyDescription="Deleted tasks stay recoverable here until permanently purged."
    />
  );
}
