<script lang="ts">
  let {
    color,
    color2 = null,
    stripes = 0,
    size = 'md',
    title = ''
  }: {
    color: string;
    /** Second colour of a half belt, drawn as the lower half */
    color2?: string | null;
    /** Marks near the tip, e.g. one per dan (grade_definitions.stripes) */
    stripes?: number;
    size?: 'sm' | 'md' | 'lg';
    title?: string;
  } = $props();

  const dims = { sm: 'w-7 h-[7px]', md: 'w-11 h-[11px]', lg: 'w-16 h-4' };
</script>

<span
  class="belt-strip {dims[size]} {size}"
  class:half={!!color2}
  style:--bc={color}
  style:--bc2={color2}
  {title}
>
  {#if stripes > 0}
    <span class="stripes" aria-hidden="true">
      {#each Array.from({ length: stripes }, (_, i) => i) as i (i)}
        <span class="stripe"></span>
      {/each}
    </span>
  {/if}
</span>

<style>
  .belt-strip {
    display: inline-block;
    flex: none;
    border-radius: 2px;
    background: var(--bc);
    border: 1px solid rgb(0 0 0 / 0.18);
    position: relative;
    overflow: hidden;
    vertical-align: middle;
  }
  /* Half belts are two-coloured along their length */
  .half {
    background: linear-gradient(to bottom, var(--bc) 50%, var(--bc2) 50%);
  }
  /* Stripes: light bars near the tip (e.g. one per dan on a black belt) */
  .stripes {
    position: absolute;
    top: 0;
    bottom: 0;
    right: 12%;
    display: flex;
    gap: var(--gap);
  }
  .stripe {
    width: var(--w);
    background: rgb(255 255 255 / 0.8);
  }
  .sm {
    --w: 1px;
    --gap: 1.5px;
  }
  .md {
    --w: 1.5px;
    --gap: 2px;
  }
  .lg {
    --w: 2px;
    --gap: 2.5px;
  }
</style>
