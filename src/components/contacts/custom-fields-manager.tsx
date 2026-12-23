'use client';

import { useTranslations } from 'next-intl';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldsBuilder } from '@/components/custom-fields/fields-builder';

interface CustomFieldsManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The field builder in a dialog, opened from the Contacts page. */
export function CustomFieldsManager({ open, onOpenChange }: CustomFieldsManagerProps) {
  const t = useTranslations('Contacts.customFields');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border bg-popover text-popover-foreground sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">{t('title')}</DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Choose the details your team records on leads, deals and companies.
          </DialogDescription>
        </DialogHeader>
        <FieldsBuilder />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Settings → Fields & tags. Admin-gated by the caller; `custom_fields`
 * RLS also rejects non-admin writes.
 */
export function CustomFieldsPanel() {
  return <FieldsBuilder />;
}
