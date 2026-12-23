import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Keys } from "@/components/keys"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { shortcuts } from "@/lib/keyboard"
import { formatSpeed, speeds } from "@/speech/speed"

type SpeedMenuProps = {
  speed: number
  onChange: (speed: number) => void
}

export function SpeedMenu({ speed, onChange }: SpeedMenuProps) {
  return (
    <DropdownMenu>
      <Tooltip>
        <DropdownMenuTrigger
          render={
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="lg"
                  aria-label={`Speed, ${formatSpeed(speed)}`}
                  aria-keyshortcuts={shortcuts.speed.aria}
                  className="w-12 px-0 tabular-nums"
                />
              }
            />
          }
        >
          {formatSpeed(speed)}
        </DropdownMenuTrigger>
        <TooltipContent>
          Speed <Keys shortcut={shortcuts.speed} />
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="top" align="center" className="min-w-24">
        <DropdownMenuGroup>
          <DropdownMenuRadioGroup
            value={speed}
            onValueChange={(value: number) => onChange(value)}
          >
            {speeds.values.map((each) => (
              <DropdownMenuRadioItem
                key={each}
                value={each}
                closeOnClick
                className="tabular-nums"
              >
                {formatSpeed(each)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
