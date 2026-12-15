export { KernbookApp, type ActiveRoute } from "./KernbookApp";
export { TransportProvider, useTransport, mockTransport } from "./context/transport-context";
export { BrandMonogram } from "./components/BrandMonogram";
export { CodeCell, type CellModel, type CellLanguage } from "./components/CodeCell";
export { VirtualizedOutput } from "./components/VirtualizedOutput";
export type { KernbookTransport, ExecutionEvent, KernelDescriptor, DoctorCheck } from "./ports";
export { installProductionGuards } from "./lib/productionGuards";
