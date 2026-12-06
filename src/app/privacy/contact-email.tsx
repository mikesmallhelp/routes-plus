"use client";

import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

interface ContactEmailProps {
  user: string;
  domain: string;
}

export function ContactEmail({ user, domain }: ContactEmailProps) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    getClientSnapshot,
    getServerSnapshot
  );

  if (!user || !domain || !isClient) {
    return null;
  }

  return (
    <span className="font-medium text-foreground select-all">
      {user}@{domain}
    </span>
  );
}
