import { createContext, useContext, type ReactNode } from "react";
import type { KernbookTransport } from "../ports";
import { mockTransport } from "./mock-transport";

export { mockTransport, resetMockSetup } from "./mock-transport";

const TransportContext = createContext<KernbookTransport>(mockTransport);

export function TransportProvider({
  transport,
  children,
}: {
  transport: KernbookTransport;
  children: ReactNode;
}) {
  return (
    <TransportContext.Provider value={transport}>
      {children}
    </TransportContext.Provider>
  );
}

export function useTransport(): KernbookTransport {
  return useContext(TransportContext);
}
