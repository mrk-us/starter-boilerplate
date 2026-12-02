"use client";

import { ConvexQueryClient } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  AuthKitProvider,
  useAccessToken,
  useAuth,
} from "@workos-inc/authkit-nextjs/components";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { useCallback, useState } from "react";
import type { ComponentProps, ReactNode } from "react";

type InitialAuth = ComponentProps<typeof AuthKitProvider>["initialAuth"];

export const ConvexClientProvider = ({
  children,
  initialAuth,
}: {
  children: ReactNode;
  initialAuth?: InitialAuth;
}) => {
  // oxlint-disable-next-line react/hook-use-state -- the lazy initializer creates one client per mount, and the client is never replaced.
  const [convex] = useState(() => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) {
      throw new Error("NEXT_PUBLIC_CONVEX_URL environment variable is not set");
    }
    return new ConvexReactClient(url);
  });

  // oxlint-disable-next-line react/hook-use-state -- the lazy initializer creates one client per mount, and the client is never replaced.
  const [queryClient] = useState(() => {
    const convexQueryClient = new ConvexQueryClient(convex);
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          queryFn: convexQueryClient.queryFn(),
          queryKeyHashFn: convexQueryClient.hashFn(),
        },
      },
    });
    convexQueryClient.connect(client);
    return client;
  });

  return (
    <AuthKitProvider initialAuth={initialAuth}>
      {/* oxlint-disable-next-line react/hooks -- ConvexProviderWithAuth takes the auth hook itself and calls it during render. */}
      <ConvexProviderWithAuth client={convex} useAuth={useAuthFromAuthKit}>
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      </ConvexProviderWithAuth>
    </AuthKitProvider>
  );
};

const useAuthFromAuthKit = () => {
  const { user, loading: isLoading } = useAuth();
  const { getAccessToken, refresh } = useAccessToken();

  const isAuthenticated = !!user;

  const fetchAccessToken = useCallback(
    async ({
      forceRefreshToken,
    }: {
      forceRefreshToken?: boolean;
    } = {}): Promise<string | null> => {
      if (!user) {
        return null;
      }

      try {
        if (forceRefreshToken) {
          return (await refresh()) ?? null;
        }

        return (await getAccessToken()) ?? null;
      } catch {
        return null;
      }
    },
    [user, refresh, getAccessToken]
  );

  return {
    fetchAccessToken,
    isAuthenticated,
    isLoading,
  };
};
