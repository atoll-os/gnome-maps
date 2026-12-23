/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */

import Adw from 'gi://Adw';
import GObject from 'gi://GObject';

/**
 * Shows the results for an entry of the route planner in a page of a stack
 * instead of a popover. To a PlacePopover it looks like a bottom sheet.
 */
export class RouteResults extends Adw.Bin {

    constructor({ stack, details, ...params }) {
        super(params);

        this._stack = stack;
        this._details = details;
        this._stack.add_child(this);
        this.add_css_class('route-results');
        // do not come back to old results
        this.connect('unmap', () => this.open = false);
    }

    get open() {
        return this._stack.visible_child === this;
    }

    set open(value) {
        if (value)
            this._stack.visible_child = this;
        else if (this.open)
            this._stack.visible_child = this._details;
    }

    get sheet() {
        return this.child;
    }

    set sheet(value) {
        this.child = value;
    }

    remove() {
        this.open = false;
        this._stack.remove(this);
    }
}

GObject.registerClass(RouteResults);
