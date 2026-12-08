import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type InputHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

interface PasswordInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  wrapperClassName?: string;
}

/** Password field with a labelled input and an accessible visibility toggle. */
export function PasswordInput({
  label,
  id,
  className,
  wrapperClassName,
  ...props
}: PasswordInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [visible, setVisible] = useState(false);

  return (
    <div className={cn("block", wrapperClassName)}>
      <label htmlFor={inputId} className="label">
        {label}
      </label>
      <span className="relative block">
        <input
          {...props}
          id={inputId}
          type={visible ? "text" : "password"}
          className={cn("input pr-10", className)}
        />
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute right-1.5 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-md p-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50 dark:hover:bg-stone-800 dark:hover:text-stone-200"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </span>
    </div>
  );
}
