<script lang="ts">
  // The Board words and orders the answers: the node's options for a list-only choice, a Confirm and a "none" button
  // for a choice made on the board.
  let { items }: { items: { text: string; run: (e: MouseEvent) => void; disabled?: boolean }[] } = $props();
</script>

<div class="choices popover">
  {#each items as item}
    <button type="button" class="popover-item" disabled={item.disabled} onclick={item.run}>{item.text}</button>
  {/each}
</div>

<style>
  .choices {
    max-width: 36rem;
    max-height: 16rem;
    overflow-y: auto;
  }
</style>
