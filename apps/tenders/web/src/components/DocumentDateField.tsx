import { IsoDateField, type IsoDateFieldProps } from '@ui/components/DateField';
import { inputBase } from '@ui/components/form';

export function DocumentDateField(props: IsoDateFieldProps) {
  return <IsoDateField {...props}
    inputClassName={`${inputBase} ui-field-with-action pr-10`}
    calendarButtonClassName="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:text-slate-400 dark:hover:bg-slate-600 [&>svg]:stroke-[1.5]" />;
}
