import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass/glass-button-group";
import { Icon } from "../ui/Icon.tsx";

/** Add Expense / Add Income as liquid glass: white for spending, the green body for money in.
 *  Its own module so the glass engine loads after the first paint, not before it. */
export default function AddActions({ onExpense, onIncome }: { onExpense: () => void; onIncome: () => void }) {
  return (
    <GlassButtonGroup size="lg" aria-label="Add a transaction">
      <GlassButtonGroup><GlassButtonGroupItem onClick={onExpense}><Icon name="arrowUR" />Add Expense</GlassButtonGroupItem></GlassButtonGroup>
      <GlassButtonGroup className="bg-[var(--green-900)] text-white"><GlassButtonGroupItem onClick={onIncome}><Icon name="plus" />Add Income</GlassButtonGroupItem></GlassButtonGroup>
    </GlassButtonGroup>
  );
}
