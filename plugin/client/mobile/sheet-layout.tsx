import { createContext, useContext, type ComponentType } from "react";

export const ExpandMobileSheet = createContext(false);

const expandedSnapPoints = ["90%"];

export function installMobileSheetLayout(module: Record<string, unknown>) {
  const Original = module.AdaptiveModalSheet as ComponentType<{
    snapPoints?: string[];
  }>;

  const Sheet: typeof Original = (props) => {
    if (!useContext(ExpandMobileSheet)) return <Original {...props} />;

    return (
      <ExpandMobileSheet.Provider value={false}>
        <Original {...props} snapPoints={expandedSnapPoints} />
      </ExpandMobileSheet.Provider>
    );
  };

  module.AdaptiveModalSheet = Sheet;
  return () => {
    if (module.AdaptiveModalSheet === Sheet)
      module.AdaptiveModalSheet = Original;
  };
}
