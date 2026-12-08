import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useSpaces } from "../api/queries";
import type { SpaceOut } from "../api/types";

const STORAGE_KEY = "journal-space";

interface SpaceContextValue {
  spaces: SpaceOut[];
  selectedSpaceId: string | null;
  selectedSpace: SpaceOut | null;
  setSelectedSpaceId: (id: string | null) => void;
  isLoading: boolean;
}

const SpaceContext = createContext<SpaceContextValue | null>(null);

function readStored(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function SpaceProvider({ children }: { children: ReactNode }) {
  const { data: spaces = [], isLoading } = useSpaces(true);
  const [selectedSpaceId, setSelectedState] = useState<string | null>(readStored);

  const setSelectedSpaceId = useCallback((id: string | null) => {
    setSelectedState(id);
    try {
      if (id) window.localStorage.setItem(STORAGE_KEY, id);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const selectedSpace = useMemo(
    () => spaces.find((space) => space.id === selectedSpaceId) ?? null,
    [spaces, selectedSpaceId],
  );

  const value = useMemo<SpaceContextValue>(
    () => ({
      spaces,
      selectedSpaceId: selectedSpace?.id ?? null,
      selectedSpace,
      setSelectedSpaceId,
      isLoading,
    }),
    [spaces, selectedSpace, setSelectedSpaceId, isLoading],
  );

  return <SpaceContext.Provider value={value}>{children}</SpaceContext.Provider>;
}

export function useSpace(): SpaceContextValue {
  const context = useContext(SpaceContext);
  if (!context) throw new Error("useSpace must be used inside SpaceProvider");
  return context;
}
