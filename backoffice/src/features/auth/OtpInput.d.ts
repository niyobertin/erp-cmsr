/** Six one-digit boxes for an emailed code. Typing moves forward, Backspace moves back, paste fills all. */
export declare function OtpInput({ value, onChange, invalid, autoFocus, disabled, }: {
    value: string;
    onChange: (value: string) => void;
    invalid?: boolean;
    autoFocus?: boolean;
    disabled?: boolean;
}): import("react").JSX.Element;
