import { CommunityBrowseList, type AddonSourceFilter, type AddonTypeFilter, type BrowseMode } from "./community-browse-list";

export function BrowsePane({
  mode,
  category,
  typeFilter = "all",
  sourceFilter = "all",
  search,
  allowAdult,
  installedIds,
  onOpen,
  onRefetch,
}: {
  mode: BrowseMode;
  category: string | null;
  typeFilter?: AddonTypeFilter;
  sourceFilter?: AddonSourceFilter;
  search?: string | null;
  allowAdult?: boolean;
  installedIds: Set<string>;
  onOpen: (id: string) => void;
  onRefetch?: () => void;
}) {
  return (
    <CommunityBrowseList
      mode={mode}
      category={category}
      typeFilter={typeFilter}
      sourceFilter={sourceFilter}
      search={search}
      allowAdult={allowAdult}
      installedIds={installedIds}
      onOpen={onOpen}
      onChange={onRefetch}
    />
  );
}
