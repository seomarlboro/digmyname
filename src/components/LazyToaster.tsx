import { Suspense, lazy } from "react";
import { useToast } from "@/hooks/use-toast";

const Toaster = lazy(() => import("@/components/ui/toaster").then((m) => ({ default: m.Toaster })));

/** The toast viewport, loaded with the first toast: only the sign-in dialog raises any. */
const LazyToaster = () => {
  const { toasts } = useToast();
  if (toasts.length === 0) return null;
  return (
    <Suspense fallback={null}>
      <Toaster />
    </Suspense>
  );
};

export default LazyToaster;
