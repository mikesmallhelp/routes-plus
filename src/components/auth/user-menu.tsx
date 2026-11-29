"use client";

import { signOut, useSession } from "next-auth/react";
import { Button } from "@/components/ui/button";

export function UserMenu() {
  const { data: session } = useSession();
  if (!session?.user) return null;

  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="text-xs text-muted-foreground truncate max-w-[140px]">
        {session.user.email ?? session.user.name}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={() => signOut()}
        className="shrink-0 cursor-pointer"
      >
        Ulos
      </Button>
    </div>
  );
}
