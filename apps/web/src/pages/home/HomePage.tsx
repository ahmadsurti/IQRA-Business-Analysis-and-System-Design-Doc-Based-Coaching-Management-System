import { ByRole } from '@/lib/auth';
import { FamilyHome } from './FamilyHome';
import { OwnerHome } from './OwnerHome';
import { StaffHome } from './StaffHome';

/** "/" once signed in: each role gets its own first screen. */
export default function HomePage() {
  return <ByRole owner={<OwnerHome />} staff={<StaffHome />} family={<FamilyHome />} />;
}
