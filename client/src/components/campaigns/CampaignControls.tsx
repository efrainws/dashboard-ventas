import { useId, useState, type ReactNode } from "react";
import { CalendarIcon, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { es } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  campaignDateString,
  dateLabel,
  parseCampaignDate,
} from "@/lib/campaignUi";

/** Separate fields; unlike the shared DatePicker, future dates are permitted unless max is explicit. */
export function CampaignDatePicker({
  id,
  label,
  value,
  onChange,
  min,
  max,
  optional = true,
  disabled = false,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  optional?: boolean;
  disabled?: boolean;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="font-sans">
        {label}
      </Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : undefined}
            className="w-full justify-start text-left font-sans font-normal normal-case tracking-normal"
          >
            <CalendarIcon className="h-4 w-4" />
            {value
              ? dateLabel(value)
              : optional
                ? "Sin límite de fecha"
                : "Selecciona una fecha"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0 rounded-none" align="start">
          <Calendar
            locale={es}
            mode="single"
            defaultMonth={parseCampaignDate(value)}
            selected={parseCampaignDate(value)}
            onSelect={date => {
              if (date) onChange(campaignDateString(date));
              setOpen(false);
            }}
            disabled={[
              ...(min ? [{ before: parseCampaignDate(min)! }] : []),
              ...(max ? [{ after: parseCampaignDate(max)! }] : []),
            ]}
            className="[&_button]:rounded-none"
          />
          {optional && (
            <div className="border-t p-2">
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                Quitar fecha
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
export function CampaignSelect({
  label,
  value,
  onChange,
  options,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="font-sans">
        {label}
      </Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full font-sans">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(option => (
            <SelectItem
              key={option.value}
              value={option.value}
              className="font-sans"
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
export function CampaignMessage({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <div
      role={error ? "alert" : "status"}
      className={`border p-4 text-sm ${error ? "border-destructive/40 bg-destructive/5 text-destructive" : "border-border bg-muted text-muted-foreground"}`}
    >
      {children}
    </div>
  );
}
export function CampaignLoading({
  children = "Cargando información…",
}: {
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 py-6 text-sm text-muted-foreground"
    >
      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
      {children}
    </div>
  );
}
export function CampaignPagination({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
  disabled = false,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (value: number) => void;
  onPageSize: (value: number) => void;
  disabled?: boolean;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-col gap-4 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground">
        {total} registros · Página {page} de {pages}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <CampaignSelect
          label="Por página"
          value={String(pageSize)}
          onChange={value => onPageSize(Number(value))}
          options={[25, 50, 100].map(value => ({
            value: String(value),
            label: String(value),
          }))}
          disabled={disabled}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Página anterior"
          disabled={disabled || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Página siguiente"
          disabled={disabled || page >= pages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
