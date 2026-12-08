import { useMe } from "../../api/queries";
import { PageLoader } from "../../components/ui/Feedback";
import { AccountSection } from "./AccountSection";
import { PasswordSection } from "./PasswordSection";
import { SessionsSection } from "./SessionsSection";

export function ProfileTab() {
  const { isLoading } = useMe();
  if (isLoading) return <PageLoader label="Loading profile" />;

  return (
    <div className="space-y-4">
      <AccountSection />
      <PasswordSection />
      <SessionsSection />
    </div>
  );
}
