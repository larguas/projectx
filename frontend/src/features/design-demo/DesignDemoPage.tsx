import * as React from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import type { LegacyColumnDef } from '@tanstack/react-table/legacy'
import { z } from 'zod'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Plus, Trash2, UserRound } from 'lucide-react'
import { toast } from 'sonner'

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DataTable } from '@/components/ui/data-table'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Progress } from '@/components/ui/progress'
import { SegmentedControl } from '@/components/ui/segmented-control'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

import { CaveatList } from '@/components/CaveatList'
import { ChartCard } from '@/components/ChartCard'
import { ComparabilityBadge, type ComparabilityLevel } from '@/components/ComparabilityBadge'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { PageHeader } from '@/components/PageHeader'
import { Section } from '@/components/Section'
import { StatCard } from '@/components/StatCard'
import { StatusBadge, type SessionStatus } from '@/components/StatusBadge'
import { useTheme, type ThemePreference } from '@/components/theme/ThemeProvider'
import { useChartTheme } from '@/lib/chart-theme'

/** Lignes par page dans la table de démo (2 pages avec 5 séances). */
const TABLE_PAGE_SIZE = 3

/** Séries de démo (données fictives — jamais de données réelles ici). */
const CHART_CURRENT_WEEK = [45, 62, 38, 71, 55, 80, 42]
const CHART_PREVIOUS_WEEK = [38, 52, 44, 61, 49, 70, 36]
const VOLUME_SPARKLINE = [320, 340, 310, 365, 380, 402, 428]
const FATIGUE_SPARKLINE = [48, 52, 55, 51, 58, 60, 62]

/** Tokens colorés présentés dans la section « Tokens ». */
const COLOR_TOKENS = [
  '--background',
  '--card',
  '--primary',
  '--secondary',
  '--muted',
  '--destructive',
  '--success',
  '--warning',
  '--border',
] as const
const RADIUS_TOKENS = ['--radius-xs', '--radius-sm', '--radius-md', '--radius-lg'] as const
const SHADOW_TOKENS = ['--shadow-soft', '--shadow-card', '--shadow-popover'] as const
const SESSION_STATUSES: SessionStatus[] = [
  'created',
  'recording',
  'completed',
  'cancelled',
  'failed',
]
const COMPARABILITY_LEVELS: ComparabilityLevel[] = [
  'identical',
  'equivalent',
  'approximate',
  'different',
  'unknown',
]

type DemoSensor = 'chest' | 'triceps' | 'quadriceps'
type DemoFrequency = 'hourly' | 'daily' | 'weekly'
type DemoPeriod = 'week' | 'month' | 'year'

interface DemoFormValues {
  name: string
  message: string
  sensor: DemoSensor
  notifications: boolean
  frequency: DemoFrequency
  threshold: number
  period: DemoPeriod
}

interface DemoSessionRow {
  id: string
  name: string
  date: string
  status: SessionStatus
}

/**
 * i18next v25 sans `CustomTypeOptions` : `t()` est retourné non typé (`string`).
 * Les clés de tableaux renvoient bien des tableaux à l'exécution — d'où le cast.
 */
function useI18nArray(key: string): string[] {
  const { t } = useTranslation()
  return React.useMemo(() => t(key, { returnObjects: true }) as unknown as string[], [t, key])
}

/** Page de démo du design system (`/_dev/design`), montée uniquement en `DEV`. */
export function DesignDemoPage() {
  const { t } = useTranslation()
  const { theme, setTheme } = useTheme()
  const chartTheme = useChartTheme()

  const [tablePage, setTablePage] = React.useState(1)
  const [errorCardState, setErrorCardState] = React.useState<'error' | 'ready'>('error')
  const [emptyCardState, setEmptyCardState] = React.useState<'empty' | 'ready'>('empty')

  const days = useI18nArray('designDemo.business.days')
  const sessionNames = useI18nArray('designDemo.business.sessions')
  const sessionDates = useI18nArray('designDemo.business.dates')

  const chartData = React.useMemo(
    () =>
      days.map((day, index) => ({
        day,
        current: CHART_CURRENT_WEEK[index] ?? 0,
        previous: CHART_PREVIOUS_WEEK[index] ?? 0,
      })),
    [days],
  )

  const tableRows = React.useMemo<DemoSessionRow[]>(
    () =>
      sessionNames.map((name, index) => ({
        id: `demo-session-${index + 1}`,
        name,
        date: sessionDates[index] ?? '',
        status: SESSION_STATUSES[index % SESSION_STATUSES.length],
      })),
    [sessionNames, sessionDates],
  )

  const tableColumns = React.useMemo<LegacyColumnDef<DemoSessionRow>[]>(
    () => [
      { accessorKey: 'name', header: t('designDemo.business.columns.name') },
      { accessorKey: 'date', header: t('designDemo.business.columns.date') },
      {
        id: 'status',
        accessorKey: 'status',
        header: t('designDemo.business.columns.status'),
        cell: ({ getValue }) => <StatusBadge kind="session" status={getValue() as SessionStatus} />,
      },
    ],
    [t],
  )

  const formSchema = React.useMemo(
    () =>
      z.object({
        name: z.string().min(1, t('designDemo.formControls.nameError')),
        message: z.string(),
        sensor: z.enum(['chest', 'triceps', 'quadriceps']),
        notifications: z.boolean(),
        frequency: z.enum(['hourly', 'daily', 'weekly']),
        threshold: z.number(),
        period: z.enum(['week', 'month', 'year']),
      }),
    [t],
  )

  const form = useForm<DemoFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      message: '',
      sensor: 'chest',
      notifications: false,
      frequency: 'daily',
      threshold: 50,
      period: 'week',
    },
  })

  if (!import.meta.env.DEV) return null

  function handleSubmit(values: DemoFormValues) {
    void values
    toast(t('designDemo.feedback.toastTitle'), {
      description: t('designDemo.feedback.toastDescription'),
    })
    form.reset()
  }

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto flex max-w-5xl flex-col gap-10 p-6 sm:p-10">
        <PageHeader
          eyebrow={t('designDemo.eyebrow')}
          title={t('designDemo.title')}
          description={t('designDemo.description')}
        />

        <Section title={t('designDemo.themeLabel')}>
          <SegmentedControl<ThemePreference>
            aria-label={t('designDemo.themeLabel')}
            name="demo-theme"
            value={theme}
            onValueChange={setTheme}
            options={[
              { value: 'system', label: t('designDemo.themes.system') },
              { value: 'light', label: t('designDemo.themes.light') },
              { value: 'dark', label: t('designDemo.themes.dark') },
            ]}
          />
        </Section>

        <Section
          title={t('designDemo.tokens.title')}
          description={t('designDemo.tokens.description')}
        >
          <div className="flex flex-col gap-8">
            <div>
              <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                {t('designDemo.tokens.colors')}
              </h3>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
                {COLOR_TOKENS.map((token) => (
                  <li key={token} className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="size-9 shrink-0 rounded-lg border border-border"
                      style={{ backgroundColor: `var(${token})` }}
                    />
                    <code className="text-xs text-muted-foreground">{token}</code>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                {t('designDemo.tokens.radii')}
              </h3>
              <ul className="flex flex-wrap items-end gap-4">
                {RADIUS_TOKENS.map((token) => (
                  <li key={token} className="flex flex-col items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-16 border border-border bg-muted"
                      style={{ borderRadius: `var(${token})` }}
                    />
                    <code className="text-xs text-muted-foreground">{token}</code>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                {t('designDemo.tokens.shadows')}
              </h3>
              <ul className="flex flex-wrap items-end gap-4">
                {SHADOW_TOKENS.map((token) => (
                  <li key={token} className="flex flex-col items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-16 rounded-xl border border-border bg-card"
                      style={{ boxShadow: `var(${token})` }}
                    />
                    <code className="text-xs text-muted-foreground">{token}</code>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                {t('designDemo.tokens.chartPalette')}
              </h3>
              <div className="flex flex-col gap-4">
                <p className="text-xs text-muted-foreground">
                  {t('designDemo.tokens.categorical')}
                </p>
                <ul className="flex flex-wrap gap-2">
                  {Array.from({ length: 14 }, (_, index) => `--chart-${index + 1}`).map((token) => (
                    <li
                      key={token}
                      className="flex items-center gap-2 rounded-full border border-border py-1 pl-1 pr-3"
                    >
                      <span
                        aria-hidden="true"
                        className="size-5 rounded-full"
                        style={{ backgroundColor: `var(${token})` }}
                      />
                      <code className="text-xs text-muted-foreground">{token}</code>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">{t('designDemo.tokens.sequential')}</p>
                <ul className="flex flex-wrap gap-2">
                  {Array.from({ length: 5 }, (_, index) => `--seq-${index + 1}`).map((token) => (
                    <li
                      key={token}
                      className="flex items-center gap-2 rounded-full border border-border py-1 pl-1 pr-3"
                    >
                      <span
                        aria-hidden="true"
                        className="size-5 rounded-full"
                        style={{ backgroundColor: `var(${token})` }}
                      />
                      <code className="text-xs text-muted-foreground">{token}</code>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </Section>

        <Section
          title={t('designDemo.typography.title')}
          description={t('designDemo.typography.description')}
        >
          <div className="flex flex-col gap-4">
            <p className="text-display font-semibold tracking-tight">
              {t('designDemo.typography.display')}
            </p>
            <p className="text-title font-semibold tracking-tight">
              {t('designDemo.typography.pageTitle')}
            </p>
            <p className="text-heading font-medium">{t('designDemo.typography.sectionTitle')}</p>
            <p className="text-subheading">{t('designDemo.typography.subheading')}</p>
            <p className="text-base text-foreground/90">{t('designDemo.typography.body')}</p>
            <p className="text-sm text-muted-foreground">{t('designDemo.typography.small')}</p>
          </div>
        </Section>

        <Section
          title={t('designDemo.buttons.title')}
          description={t('designDemo.buttons.description')}
        >
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-3">
              <Button>{t('designDemo.buttons.primary')}</Button>
              <Button variant="volt">{t('designDemo.buttons.volt')}</Button>
              <Button variant="secondary">{t('designDemo.buttons.secondary')}</Button>
              <Button variant="ghost">{t('designDemo.buttons.ghost')}</Button>
              <Button variant="destructive">{t('designDemo.buttons.destructive')}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm">{t('designDemo.buttons.small')}</Button>
              <Button size="lg">{t('designDemo.buttons.large')}</Button>
              <Button>
                <Plus aria-hidden="true" />
                {t('designDemo.buttons.withIcon')}
              </Button>
              <Button
                variant="destructive"
                size="icon"
                aria-label={t('designDemo.buttons.iconOnly')}
              >
                <Trash2 aria-hidden="true" />
              </Button>
              <Button disabled>{t('designDemo.buttons.disabled')}</Button>
            </div>
          </div>
        </Section>

        <Section
          title={t('designDemo.formControls.title')}
          description={t('designDemo.formControls.description')}
        >
          <Form {...form}>
            <form
              className="flex max-w-xl flex-col gap-6"
              onSubmit={form.handleSubmit(handleSubmit)}
              noValidate
            >
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('designDemo.formControls.nameLabel')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t('designDemo.formControls.namePlaceholder')}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>{t('designDemo.formControls.nameHelp')}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="message"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('designDemo.formControls.messageLabel')}</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder={t('designDemo.formControls.messagePlaceholder')}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="sensor"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('designDemo.formControls.sensorLabel')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue
                            placeholder={t('designDemo.formControls.sensorPlaceholder')}
                          />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="chest">
                          {t('designDemo.formControls.sensors.chest')}
                        </SelectItem>
                        <SelectItem value="triceps">
                          {t('designDemo.formControls.sensors.triceps')}
                        </SelectItem>
                        <SelectItem value="quadriceps">
                          {t('designDemo.formControls.sensors.quadriceps')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="notifications"
                render={({ field }) => (
                  <FormItem className="flex-row items-center justify-between">
                    <FormLabel>{t('designDemo.formControls.notificationsLabel')}</FormLabel>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="frequency"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('designDemo.formControls.frequencyLabel')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="hourly">
                          {t('designDemo.formControls.frequencies.hourly')}
                        </SelectItem>
                        <SelectItem value="daily">
                          {t('designDemo.formControls.frequencies.daily')}
                        </SelectItem>
                        <SelectItem value="weekly">
                          {t('designDemo.formControls.frequencies.weekly')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="threshold"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('designDemo.formControls.thresholdLabel')}</FormLabel>
                    <FormControl>
                      <Slider
                        label={t('designDemo.formControls.thresholdLabel')}
                        value={[field.value]}
                        onValueChange={(next) => field.onChange(next[0])}
                        min={0}
                        max={100}
                        step={5}
                      />
                    </FormControl>
                    <p className="text-xs tabular-nums text-muted-foreground">{field.value}</p>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="period"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('designDemo.formControls.periodLabel')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="week">
                          {t('designDemo.formControls.periods.week')}
                        </SelectItem>
                        <SelectItem value="month">
                          {t('designDemo.formControls.periods.month')}
                        </SelectItem>
                        <SelectItem value="year">
                          {t('designDemo.formControls.periods.year')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button type="submit" className="self-start">
                {t('designDemo.formControls.submit')}
              </Button>
            </form>
          </Form>
        </Section>

        <Section
          title={t('designDemo.overlays.title')}
          description={t('designDemo.overlays.description')}
        >
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Tabs defaultValue="sessions">
              <TabsList aria-label={t('designDemo.overlays.tabsLabel')}>
                <TabsTrigger value="sessions">{t('designDemo.overlays.tabSessions')}</TabsTrigger>
                <TabsTrigger value="signals">{t('designDemo.overlays.tabSignals')}</TabsTrigger>
                <TabsTrigger value="reports">{t('designDemo.overlays.tabReports')}</TabsTrigger>
              </TabsList>
              <TabsContent value="sessions" className="pt-4">
                {t('designDemo.overlays.tabContent', { tab: t('designDemo.overlays.tabSessions') })}
              </TabsContent>
              <TabsContent value="signals" className="pt-4">
                {t('designDemo.overlays.tabContent', { tab: t('designDemo.overlays.tabSignals') })}
              </TabsContent>
              <TabsContent value="reports" className="pt-4">
                {t('designDemo.overlays.tabContent', { tab: t('designDemo.overlays.tabReports') })}
              </TabsContent>
            </Tabs>

            <Accordion
              type="single"
              collapsible
              aria-label={t('designDemo.overlays.accordionLabel')}
            >
              <AccordionItem value="approximate">
                <AccordionTrigger>{t('designDemo.overlays.questionA')}</AccordionTrigger>
                <AccordionContent>{t('designDemo.overlays.answerA')}</AccordionContent>
              </AccordionItem>
              <AccordionItem value="mvc">
                <AccordionTrigger>{t('designDemo.overlays.questionB')}</AccordionTrigger>
                <AccordionContent>{t('designDemo.overlays.answerB')}</AccordionContent>
              </AccordionItem>
            </Accordion>

            <Dialog>
              <DialogTrigger asChild>
                <Button variant="secondary">{t('designDemo.overlays.dialogOpen')}</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t('designDemo.overlays.dialogTitle')}</DialogTitle>
                  <DialogDescription>
                    {t('designDemo.overlays.dialogDescription')}
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="ghost">{t('designDemo.overlays.dialogCancel')}</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button variant="destructive">{t('designDemo.overlays.dialogConfirm')}</Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Sheet>
              <SheetTrigger asChild>
                <Button variant="secondary">{t('designDemo.overlays.sheetOpen')}</Button>
              </SheetTrigger>
              <SheetContent side="right">
                <SheetHeader>
                  <SheetTitle>{t('designDemo.overlays.sheetTitle')}</SheetTitle>
                  <SheetDescription>{t('designDemo.overlays.sheetDescription')}</SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-4 px-4">
                  <Avatar>
                    <AvatarFallback>
                      <UserRound aria-hidden="true" />
                    </AvatarFallback>
                  </Avatar>
                  <Separator />
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
                <SheetFooter>
                  <SheetClose asChild>
                    <Button>{t('designDemo.overlays.dialogCancel')}</Button>
                  </SheetClose>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="secondary">{t('designDemo.overlays.popoverOpen')}</Button>
              </PopoverTrigger>
              <PopoverContent className="w-64">
                <PopoverHeader>
                  <PopoverTitle>{t('designDemo.overlays.popoverTitle')}</PopoverTitle>
                  <PopoverDescription>
                    {t('designDemo.overlays.popoverDescription')}
                  </PopoverDescription>
                </PopoverHeader>
                <div className="flex flex-col gap-3">
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox aria-label={t('designDemo.overlays.tabSessions')} />
                    {t('designDemo.overlays.tabSessions')}
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox defaultChecked aria-label={t('designDemo.overlays.tabSignals')} />
                    {t('designDemo.overlays.tabSignals')}
                  </label>
                </div>
              </PopoverContent>
            </Popover>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">{t('designDemo.overlays.menuLabel')}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>{t('designDemo.business.columns.name')}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem>{t('designDemo.overlays.menuItemDuplicate')}</DropdownMenuItem>
                <DropdownMenuItem>{t('designDemo.overlays.menuItemRename')}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-destructive">
                  {t('designDemo.overlays.menuItemDelete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <TooltipProvider delayDuration={100}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost">{t('designDemo.overlays.tooltipTrigger')}</Button>
                </TooltipTrigger>
                <TooltipContent>{t('designDemo.overlays.tooltipText')}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        </Section>

        <Section
          title={t('designDemo.feedback.title')}
          description={t('designDemo.feedback.description')}
        >
          <div className="flex flex-col gap-8">
            <div>
              <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                {t('designDemo.feedback.badgesLabel')}
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <Badge>{t('designDemo.feedback.badgeVariants.default')}</Badge>
                <Badge variant="primary">{t('designDemo.feedback.badgeVariants.primary')}</Badge>
                <Badge variant="secondary">
                  {t('designDemo.feedback.badgeVariants.secondary')}
                </Badge>
                <Badge variant="outline">{t('designDemo.feedback.badgeVariants.outline')}</Badge>
                <Badge variant="success">{t('designDemo.feedback.badgeVariants.success')}</Badge>
                <Badge variant="warning">{t('designDemo.feedback.badgeVariants.warning')}</Badge>
                <Badge variant="destructive">
                  {t('designDemo.feedback.badgeVariants.destructive')}
                </Badge>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-3 rounded-xl border border-border p-5">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
              </div>
              <div className="flex flex-col justify-center gap-3">
                <Label htmlFor="demo-progress">{t('designDemo.feedback.progressLabel')}</Label>
                <Progress
                  id="demo-progress"
                  label={t('designDemo.feedback.progressLabel')}
                  value={65}
                />
              </div>
              <div className="flex items-center gap-3">
                <Avatar>
                  <AvatarFallback>
                    <UserRound aria-hidden="true" />
                  </AvatarFallback>
                </Avatar>
                <Separator orientation="vertical" className="h-10" />
                <Badge variant="outline">{t('designDemo.feedback.badgeVariants.outline')}</Badge>
              </div>
              <div className="flex items-center">
                <Button
                  variant="secondary"
                  onClick={() =>
                    toast(t('designDemo.feedback.toastTitle'), {
                      description: t('designDemo.feedback.toastDescription'),
                    })
                  }
                >
                  {t('designDemo.feedback.toastOpen')}
                </Button>
              </div>
            </div>
          </div>
        </Section>

        <Section
          title={t('designDemo.business.title')}
          description={t('designDemo.business.description')}
        >
          <div className="flex flex-col gap-8">
            <div>
              <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                {t('designDemo.business.statCardsLabel')}
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label={t('designDemo.business.stats.volume')}
                  value={428}
                  unit={t('designDemo.business.stats.volumeUnit')}
                  delta={t('designDemo.business.stats.volumeDelta')}
                  deltaTrend="up"
                  deltaTone="positive"
                  sparkline={VOLUME_SPARKLINE}
                />
                <StatCard
                  label={t('designDemo.business.stats.fatigue')}
                  value={62}
                  unit={t('designDemo.business.stats.fatigueUnit')}
                  delta={t('designDemo.business.stats.fatigueDelta')}
                  deltaTrend="up"
                  sparkline={FATIGUE_SPARKLINE}
                />
                <StatCard
                  label={t('designDemo.business.stats.peakPower')}
                  value={342}
                  unit={t('designDemo.business.stats.peakPowerUnit')}
                />
                <StatCard label={t('designDemo.business.stats.volume')} value={0} loading />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="flex flex-col gap-3">
                <h3 className="text-sm font-medium text-muted-foreground">
                  {t('designDemo.business.sessionStatuses')}
                </h3>
                <div className="flex flex-wrap items-center gap-2.5">
                  {SESSION_STATUSES.map((status) => (
                    <StatusBadge key={status} kind="session" status={status} />
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <h3 className="text-sm font-medium text-muted-foreground">
                  {t('designDemo.business.analysisStatuses')}
                </h3>
                <div className="flex flex-wrap items-center gap-2.5">
                  {(['pending', 'running', 'succeeded', 'failed'] as const).map((status) => (
                    <StatusBadge key={status} kind="analysis" status={status} />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-medium text-muted-foreground">
                {t('designDemo.business.comparabilityLabel')}
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                {COMPARABILITY_LEVELS.map((level) => (
                  <ComparabilityBadge key={level} level={level} />
                ))}
              </div>
            </div>

            <CaveatList
              title={t('designDemo.business.caveatsLabel')}
              items={[
                t('designDemo.business.caveatA'),
                t('designDemo.business.caveatB'),
                t('designDemo.business.caveatC'),
              ]}
            />
          </div>
        </Section>

        <Section title={t('designDemo.business.chartsLabel')}>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ChartCard
              title={t('designDemo.business.chartTitle')}
              description={t('designDemo.business.chartDescription')}
              legend={[
                { label: t('designDemo.business.legendCurrent'), swatchClass: 'bg-chart-1' },
                { label: t('designDemo.business.legendPrevious'), swatchClass: 'bg-chart-3' },
              ]}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                  />
                  <RechartsTooltip cursor={{ fill: 'transparent' }} />
                  <Bar
                    dataKey="current"
                    name={t('designDemo.business.legendCurrent')}
                    fill={chartTheme.categorical[0]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="previous"
                    name={t('designDemo.business.legendPrevious')}
                    fill={chartTheme.categorical[2]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title={t('designDemo.business.chartLoading')} state="loading" />

            <ChartCard
              title={t('designDemo.business.chartError')}
              state={errorCardState}
              onRetry={() => setErrorCardState('ready')}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                  />
                  <Bar
                    dataKey="current"
                    name={t('designDemo.business.legendCurrent')}
                    fill={chartTheme.categorical[0]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title={t('designDemo.business.chartEmpty')}
              state={emptyCardState}
              emptyMessage={t('designDemo.business.emptyChartMessage')}
              emptyActionLabel={t('designDemo.business.emptyChartAction')}
              onEmptyAction={() => setEmptyCardState('ready')}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                  />
                  <Bar
                    dataKey="current"
                    name={t('designDemo.business.legendCurrent')}
                    fill={chartTheme.categorical[0]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        </Section>

        <Section
          title={t('designDemo.business.tableLabel')}
          description={t('designDemo.business.tableDescription')}
        >
          <DataTable<DemoSessionRow>
            columns={tableColumns}
            data={tableRows.slice((tablePage - 1) * TABLE_PAGE_SIZE, tablePage * TABLE_PAGE_SIZE)}
            totalCount={tableRows.length}
            page={tablePage}
            pageSize={TABLE_PAGE_SIZE}
            onPageChange={setTablePage}
            getRowId={(row) => row.id}
          />
        </Section>

        <footer className="flex justify-end pb-4">
          <LanguageSwitcher />
        </footer>
      </div>
    </main>
  )
}
