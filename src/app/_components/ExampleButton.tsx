import { css } from "@/styled-system/css";

type ExampleButtonProps = {
  label: string;
  variant?: "primary" | "secondary";
  onClick?: () => void;
};

export function ExampleButton({
  label,
  variant = "primary",
  onClick,
}: ExampleButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={css(
        {
          cursor: "pointer",
          borderRadius: "sm",
          borderStyle: "none",
          px: "4",
          py: "2",
          fontWeight: "bold",
        },
        variant === "primary"
          ? { bg: "wine", color: "ticket" }
          : { bg: "ticket", color: "ink" },
      )}
    >
      {label}
    </button>
  );
}
