import { createContext } from "react";

export const PreparationContext = createContext<{
  orders: { sessionId: string; number: number }[];
  dismiss: () => void;
} | null>(null);
