<script lang="ts">
  let { log }: { log: { text: string; heading?: boolean }[] } = $props();
</script>

<section class="log panel" aria-label="What happened">
  <h2 class="h-display board soft">What happened</h2>
  {#if log.length}
    <ol>{#each log as line, i}
        <!-- An explicit number: the headings are list items too, and would otherwise take one. -->
        <li class:heading={line.heading} value={log.slice(0, i + 1).filter((l) => !l.heading).length}>{line.text}</li>
      {/each}</ol>
  {:else}
    <p class="none text-note">Nothing yet. Your plays show up here.</p>
  {/if}
</section>

<style>
  .log {
    max-height: 80vh;
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-log);
    overflow-y: auto;
  }
  .log h2 {
    margin: 0 0 var(--space-1);
  }
  .log ol {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding-left: var(--space-4);
  }
  /* A phase line starts a turn step's run of events, so it reads as a heading, not an event. */
  .log li.heading {
    margin-top: var(--space-1);
    color: var(--heading);
    font-weight: 700;
    list-style: none;
    margin-left: calc(-1 * var(--space-4));
  }
</style>
