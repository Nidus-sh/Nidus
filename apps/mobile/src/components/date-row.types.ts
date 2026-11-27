export type DateRowProps = {
  title: string;
  value: Date | null;
  onChange: (date: Date | null) => void;
  /** Shows Clear while a date is set. */
  optional?: boolean;
};
