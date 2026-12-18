import { ListWorkspace } from "@/components/organization/list-workspace";

export default async function ListPage({
  params,
}: {
  readonly params: Promise<{ readonly listId: string }>;
}) {
  const { listId } = await params;
  return <ListWorkspace listId={listId} />;
}
