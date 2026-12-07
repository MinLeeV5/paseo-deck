import { createContext, useContext, type ComponentType } from "react";

type SheetLayout = "resource" | "picker";
export const MobileSheetLayout = createContext<SheetLayout | null>(null);

const expandedSnapPoints = ["90%"];

export function installMobileSheetLayout(module: Record<string, unknown>) {
  const Original = module.AdaptiveModalSheet as ComponentType<{
    snapPoints?: string[];
    header?: unknown;
  }>;

  const Sheet: typeof Original = (props) => {
    const layout = useContext(MobileSheetLayout);
    if (!layout) return <Original {...props} />;

    return (
      <MobileSheetLayout.Provider value={null}>
        <Original
          {...props}
          snapPoints={expandedSnapPoints}
          header={layout === "resource" ? undefined : props.header}
        />
      </MobileSheetLayout.Provider>
    );
  };

  module.AdaptiveModalSheet = Sheet;
  return () => {
    if (module.AdaptiveModalSheet === Sheet)
      module.AdaptiveModalSheet = Original;
  };
}
