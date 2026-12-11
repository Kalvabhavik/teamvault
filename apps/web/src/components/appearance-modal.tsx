"use client";

import * as React from "react";
import { Check, Moon, Palette, RotateCcw, Sun, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  type FontSizeOption,
  type ThemeOption,
  useWorkspace,
} from "@/contexts/workspace-context";
import { cn } from "@/lib/utils";

interface AppearanceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const THEME_CARDS: {
  key: ThemeOption;
  label: string;
  desc: string;
  canvasBg: string;
  sidebarBg: string;
  panelBg: string;
  icon: typeof Sun;
}[] = [
  {
    key: "stone",
    label: "Soft Stone",
    desc: "Cool matte slate & frosted white",
    canvasBg: "#B4B6B9",
    sidebarBg: "#3A3A3C",
    panelBg: "#F3F3F4",
    icon: Sun,
  },
  {
    key: "midnight",
    label: "Midnight Dark",
    desc: "Obsidian slate for low-light focus",
    canvasBg: "#0F1115",
    sidebarBg: "#1B1D25",
    panelBg: "#20232B",
    icon: Moon,
  },
  {
    key: "paper",
    label: "Warm Paper",
    desc: "Editorial cream & warm espresso",
    canvasBg: "#DCD3C1",
    sidebarBg: "#2E2925",
    panelBg: "#FBF9F5",
    icon: Palette,
  },
];

const FONT_SIZES: { key: FontSizeOption; label: string; px: string }[] = [
  { key: "sm", label: "Compact", px: "14px" },
  { key: "md", label: "Balanced", px: "16px" },
  { key: "lg", label: "Comfortable", px: "18px" },
];

export function AppearanceModal({
  open,
  onOpenChange,
}: AppearanceModalProps) {
  const {
    theme,
    fontSize,
    setTheme,
    setFontSize,
    resetAppearance,
  } = useWorkspace();

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Theme & Typography"
      description="Customize the workspace theme and font scale. Changes apply immediately and persist in your browser."
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={resetAppearance}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Theme Selector */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#141415]">
            <Palette className="h-3.5 w-3.5 text-[#E85D3F]" />
            <span>Workspace Theme</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {THEME_CARDS.map((card) => {
              const Icon = card.icon;
              const active = theme === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setTheme(card.key)}
                  aria-pressed={active}
                  className={cn(
                    "relative rounded-[20px] p-3 text-left transition-all",
                    active
                      ? "bg-[#E85D3F]/10 ring-2 ring-[#E85D3F]"
                      : "bg-[#F3F3F4] hover:bg-[#EAEAEF]",
                  )}
                >
                  <div
                    className="mb-2.5 flex h-12 items-stretch gap-1.5 rounded-xl p-1.5 shadow-inner"
                    style={{ backgroundColor: card.canvasBg }}
                  >
                    <div
                      className="w-4 rounded-md"
                      style={{ backgroundColor: card.sidebarBg }}
                    />
                    <div
                      className="flex-1 rounded-md"
                      style={{ backgroundColor: card.panelBg }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#141415]">
                      <Icon className="h-3.5 w-3.5 text-[#E85D3F]" />
                      {card.label}
                    </span>
                    {active ? (
                      <Check className="h-3.5 w-3.5 text-[#E85D3F]" />
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-[10px] leading-snug text-[#71717A]">
                    {card.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font Size Selector */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#141415]">
            <Type className="h-3.5 w-3.5 text-[#E85D3F]" />
            <span>Font Size</span>
          </div>
          <div className="grid grid-cols-3 gap-2 rounded-[20px] bg-[#E8E8EB] p-1.5">
            {FONT_SIZES.map((opt) => {
              const active = fontSize === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFontSize(opt.key)}
                  aria-pressed={active}
                  className={cn(
                    "rounded-[16px] px-3 py-2 text-center transition-all",
                    active
                      ? "bg-white text-[#141415] shadow-sm"
                      : "text-[#52525B] hover:text-[#141415]",
                  )}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[10px] text-[#71717A]">{opt.px}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
