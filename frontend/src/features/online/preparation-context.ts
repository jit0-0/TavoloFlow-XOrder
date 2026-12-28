import { createContext } from "react";

export const PreparationContext = createContext<{ numbers: number[]; dismiss: () => void } | null>(
  null,
);
