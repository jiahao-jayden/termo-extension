import { QueryClient, useMutation, useQuery } from "@tanstack/react-query";
import { createBackendClient } from "@termo/extension/page";
import { toast } from "@termo/extension/ui";
import { meetingNotesContract } from "../../contract";
import type { MeetingRecord } from "../../session/types";

export const backend = createBackendClient(meetingNotesContract);
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1 }, mutations: { gcTime: 0 } },
});

export function useMeetings(search: string) {
  const list = useQuery(
    {
      queryKey: ["meeting", "list", search],
      queryFn: () => backend.listMeetings({ search }),
      refetchInterval: 1500,
      gcTime: 0,
    },
    client,
  );
  const active = useQuery(
    {
      queryKey: ["meeting", "active"],
      queryFn: () => backend.getActiveStatus(),
      refetchInterval: 1500,
    },
    client,
  );
  const provider = useQuery(
    {
      queryKey: ["meeting", "provider"],
      queryFn: () => backend.getProviderInfo(),
      refetchInterval: 10000,
    },
    client,
  );
  const action = useMutation(
    {
      mutationFn: ({ run }: { run: () => Promise<unknown>; message?: string }) => run(),
      onError: (error) => toast(error.message, "error"),
      onSuccess: (_, input) => {
        if (input.message) toast(input.message, "success");
      },
      onSettled: () => client.invalidateQueries({ queryKey: ["meeting"] }),
    },
    client,
  );
  return {
    meetings: list.data ?? [],
    activeStatus: active.data,
    providerInfo: provider.data,
    providerFailed: provider.isError,
    loading: list.isPending,
    failed: list.isError && !list.data,
    busy: action.isPending,
    runAction: (run: () => Promise<unknown>, message?: string) => action.mutate({ run, message }),
  };
}

export function useRecording(selected: MeetingRecord | undefined) {
  const id =
    selected &&
    ["recorded", "ready", "failed"].includes(selected.status) &&
    !selected.audioDeleted &&
    selected.audioChunks.length > 0
      ? selected.id
      : undefined;
  return useQuery(
    {
      queryKey: ["recording", id],
      queryFn: () => backend.getAudioDataUrl({ meetingId: id! }),
      enabled: !!id,
      staleTime: Infinity,
      gcTime: 0,
      retry: false,
    },
    client,
  ).data;
}
